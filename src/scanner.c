#include "tree_sitter/parser.h"
#include "tokens.h"
#include "tree_sitter/alloc.h"
#include <string.h>

enum AfterBrace {
  BRACE_ENDS,
  BRACE_IN_VALUE,
  BRACE_BEFORE_ELSE,
};

typedef struct {
  uint8_t after_brace;
  bool in_string;
  bool in_char;
  bool single_angle;
  uint8_t raw_hashes;
} Scanner;

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool is_scalar(int32_t c) {
  return (uint32_t)c <= 0x10ffff && (c < 0xd800 || c > 0xdfff);
}

static bool high_surrogate(int32_t c) {
  return c >= 0xd800 && c <= 0xdbff;
}

static int32_t take_scalar(TSLexer *lexer) {
  int32_t first = lexer->lookahead;
  lexer->advance(lexer, false);
  if (first < 0xd800 || first > 0xdfff) return first;
  int32_t low = lexer->lookahead;
  if (first > 0xdbff || low < 0xdc00 || low > 0xdfff) return -1;
  lexer->advance(lexer, false);
  return 0x10000 + ((first - 0xd800) << 10) + (low - 0xdc00);
}

static bool has_character(TSLexer *lexer) {
  int32_t c = lexer->lookahead;
  return c ? is_scalar(c) || high_surrogate(c) : !lexer->eof(lexer);
}

enum { PASS = -2 };

static bool emit(TSLexer *lexer, const bool *valid, int kind) {
  if (kind < 0 || !valid[kind]) return false;
  lexer->result_symbol = (TSSymbol)kind;
  return true;
}

static bool emit_marked(TSLexer *lexer, const bool *valid, int kind) {
  bool emitted = emit(lexer, valid, kind);
  if (lexer->lookahead > 127) advance(lexer);
  return emitted;
}

static int marked(TSLexer *lexer, int kind) {
  lexer->mark_end(lexer);
  return kind;
}

static bool take(TSLexer *lexer, int32_t c) {
  if (lexer->lookahead != c) return false;
  advance(lexer);
  return true;
}

static bool whitespace(int32_t c) {
  const size_t count = sizeof(whitespace_ranges) / sizeof(*whitespace_ranges);
  for (size_t i = 0; i < count; ++i) {
    if (c < whitespace_ranges[i].lo) return false;
    if (c <= whitespace_ranges[i].hi) return true;
  }
  return false;
}

static int line_comment(TSLexer *lexer, bool mark_token) {
  int kind = LINE_COMMENT;
  if (mark_token) lexer->mark_end(lexer);
  if (take(lexer, '!')) kind = INNER_LINE_DOC;
  else if (take(lexer, '/') && lexer->lookahead != '/') kind = OUTER_LINE_DOC;
  if (mark_token && kind != LINE_COMMENT) lexer->mark_end(lexer);
  while (has_character(lexer) && lexer->lookahead != '\n') {
    if (lexer->lookahead != '\r') {
      if (take_scalar(lexer) < 0) return -1;
      continue;
    }
    advance(lexer);
    if (lexer->lookahead == '\n') {
      if (kind == LINE_COMMENT) return kind;
      break;
    }
    if (kind != LINE_COMMENT) return -1;
  }
  if (kind != LINE_COMMENT) take(lexer, '\n');
  return kind;
}

static int block_comment(TSLexer *lexer, bool mark_token) {
  if (mark_token) lexer->mark_end(lexer);
  int kind = BLOCK_COMMENT;
  size_t depth = 1;
  if (take(lexer, '!')) kind = INNER_BLOCK_DOC;
  else if (take(lexer, '*')) {
    if (take(lexer, '/')) return BLOCK_COMMENT;
    if (lexer->lookahead != '*') kind = OUTER_BLOCK_DOC;
  }
  if (mark_token && kind != BLOCK_COMMENT) lexer->mark_end(lexer);
  while (depth && has_character(lexer)) {
    if (take(lexer, '/')) {
      if (take(lexer, '*')) ++depth;
    } else if (take(lexer, '*')) {
      if (take(lexer, '/')) --depth;
    } else if (kind != BLOCK_COMMENT && take(lexer, '\r')) {
      if (!take(lexer, '\n')) return -1;
    } else if (take_scalar(lexer) < 0) return -1;
  }
  return depth ? -1 : kind;
}

static int after_slash(TSLexer *lexer, bool mark_token) {
  if (take(lexer, '/')) return line_comment(lexer, mark_token);
  if (take(lexer, '*')) return block_comment(lexer, mark_token);
  return lexer->lookahead == '=' ? -1 : SLASH;
}

static bool skip_trivia(TSLexer *lexer) {
  for (;;) {
    while (whitespace(lexer->lookahead)) advance(lexer);
    if (!take(lexer, '/')) return true;
    int kind = after_slash(lexer, false);
    if (kind != BLOCK_COMMENT && kind != LINE_COMMENT) return false;
  }
}

static bool before_block(TSLexer *lexer) {
  return skip_trivia(lexer) && lexer->lookahead == '{';
}

static bool is_shebang(TSLexer *lexer) {
  return take(lexer, '#') &&
    take(lexer, '!') &&
    (!skip_trivia(lexer) || lexer->lookahead != '[');
}

static unsigned xid_kind(int32_t c) {
  if ((uint32_t)c < sizeof(ascii_identifier_kind))
    return ascii_identifier_kind[c];
  size_t lo = 0, hi = sizeof(xid_ranges) / sizeof(*xid_ranges);
  while (lo < hi) {
    size_t mid = lo + (hi - lo) / 2;
    if ((uint32_t)c < xid_ranges[mid].lo) hi = mid;
    else if ((uint32_t)c > xid_ranges[mid].hi) lo = mid + 1;
    else return xid_ranges[mid].kind;
  }
  return 0;
}

// Consumes a surrogate pair split across UTF-16 input chunks to read it.
static int32_t peek_scalar(TSLexer *lexer) {
  return high_surrogate(lexer->lookahead) ? take_scalar(lexer)
                                          : lexer->lookahead;
}

enum { WORD_SIZE = sizeof("abstract") + 1 };

typedef struct {
  char text[WORD_SIZE];
  size_t length;
  bool supplementary;
} Word;

static void add_character(Word *word, int32_t c) {
  if (word->length < sizeof(word->text) - 1)
    word->text[word->length++] = c < 128 ? (char)c : '?';
  word->supplementary |= c > 0xffff;
}

// Classifying a surrogate pair split across UTF-16 input chunks consumes it,
// so token ends are marked before reading a word.
static bool word_start(TSLexer *lexer, Word *word) {
  int32_t c = lexer->lookahead;
  if (xid_kind(c) != 2 && !high_surrogate(c)) return false;
  c = take_scalar(lexer);
  if (xid_kind(c) != 2) return false;
  add_character(word, c);
  return true;
}

// Returns the lookahead after the word, or -1 when the character after the
// word was consumed to classify it.
static int32_t read_word(TSLexer *lexer, Word *word, bool mark) {
  for (;;) {
    int32_t c = lexer->lookahead;
    if (!xid_kind(c) && !high_surrogate(c)) return c;
    c = take_scalar(lexer);
    if (!xid_kind(c)) return -1;
    add_character(word, c);
    if (mark) lexer->mark_end(lexer);
  }
}

static bool listed(const char *word, const char *const *words) {
  while (*words && strcmp(word, *words)) ++words;
  return *words;
}

static bool take_word(TSLexer *lexer, const char *const *words) {
  Word word = {0};
  read_word(lexer, &word, false);
  return listed(word.text, words);
}

static bool visibility_keyword(const char *word) {
  static const char *const words[] = {"crate", "self", "super", NULL};
  return listed(word, words);
}

static bool path_keyword(const char *word) {
  return visibility_keyword(word) || !strcmp(word, "Self");
}

// Sets *next as read_word does.
static bool raw_name(TSLexer *lexer, int32_t *next) {
  Word name = {0};
  if (!word_start(lexer, &name)) return false;
  *next = read_word(lexer, &name, false);
  return !path_keyword(name.text) && strcmp(name.text, "_");
}

static int digit_value(int32_t c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return 16;
}

static int escape_digits(TSLexer *lexer, bool unicode) {
  int value = 0;
  for (int i = 0; i < (unicode ? 6 : 2); ++i) {
    int digit = digit_value(lexer->lookahead);
    if (digit == 16) return unicode && i ? value : -1;
    value = value * 16 + digit;
    advance(lexer);
    if (unicode) {
      while (take(lexer, '_')) {
      }
    }
  }
  return value;
}

static int escape_part(TSLexer *lexer, int simple, bool mark_prefix) {
  if (lexer->eof(lexer)) return -1;
  int32_t c = lexer->lookahead;
  if (c == '\n' || c == '\r') {
    if (simple == CHAR_ESCAPE || simple == BYTE_ESCAPE) return -1;
    take(lexer, '\r');
    if (!take(lexer, '\n')) return -1;
    while (
      lexer->lookahead == ' ' ||
      lexer->lookahead == '\t' ||
      lexer->lookahead == '\n' ||
      lexer->lookahead == '\r'
    )
      advance(lexer);
    return simple;
  }
  advance(lexer);
  bool c_string = simple == C_STRING_ESCAPE;
  if (c != 'x' && c != 'u') {
    if (
      c == '\'' ||
      c == '"' ||
      c == '\\' ||
      c == 'n' ||
      c == 'r' ||
      c == 't' ||
      (c == '0' && !c_string)
    )
      return simple;
    return -1;
  }
  if (mark_prefix) lexer->mark_end(lexer);
  bool byte = simple == BYTE_ESCAPE || simple == BYTE_STRING_ESCAPE;
  bool unicode = c == 'u';
  if (unicode && (byte || !take(lexer, '{'))) return -1;
  int value = escape_digits(lexer, unicode);
  if (value < 0 || (c_string && !value)) return -1;
  if (unicode) {
    if (!is_scalar(value) || !take(lexer, '}')) return -1;
  } else if (!byte && !c_string && value > 0x7f) return -1;
  if (byte) return BYTE_ESCAPE_PREFIX;
  return c_string ? C_STRING_ESCAPE_PREFIX : TEXT_ESCAPE_PREFIX;
}

static int character_part(TSLexer *lexer, bool byte, bool mark_prefix) {
  if (take(lexer, '\\'))
    return escape_part(lexer, byte ? BYTE_ESCAPE : CHAR_ESCAPE, mark_prefix);
  int32_t c = lexer->lookahead;
  if (
    !has_character(lexer) ||
    c == '\'' ||
    c == '\n' ||
    c == '\t' ||
    c == '\r' ||
    (byte && c > 127)
  )
    return -1;
  if (take_scalar(lexer) < 0) return -1;
  return byte ? BYTE_CONTENT : CHAR_CONTENT;
}

static int character_start(TSLexer *lexer, bool byte) {
  if (character_part(lexer, byte, false) < 0 || !take(lexer, '\'')) return -1;
  return byte ? BYTE_START : CHAR_START;
}

static int string_part(TSLexer *lexer, bool byte, bool c_string) {
  if (take(lexer, '\\')) {
    int simple = byte ? BYTE_STRING_ESCAPE
      : c_string      ? C_STRING_ESCAPE
                      : STRING_ESCAPE;
    return escape_part(lexer, simple, true);
  }
  bool any = false;
  while (
    has_character(lexer) && lexer->lookahead != '"' && lexer->lookahead != '\\'
  ) {
    if ((byte && lexer->lookahead > 127) || (c_string && !lexer->lookahead))
      break;
    if (take(lexer, '\r')) {
      if (!take(lexer, '\n')) return -1;
    } else if (take_scalar(lexer) < 0) return -1;
    any = true;
  }
  if (!any) return -1;
  if (byte) return BYTE_STRING_CONTENT;
  return c_string ? C_STRING_CONTENT : STRING_CONTENT;
}

static int string_start(TSLexer *lexer, int kind) {
  while (!lexer->eof(lexer)) {
    if (take(lexer, '"')) return kind;
    if (take(lexer, '\\') && lexer->eof(lexer)) break;
    advance(lexer);
  }
  return -1;
}

static bool is_keyword(const char *name) {
  for (size_t i = 0; i < sizeof(keywords) / sizeof(*keywords); ++i)
    if (!strcmp(name, keywords[i])) return true;
  return false;
}

// Sets *next as read_word does for a lifetime.
static int after_apostrophe(TSLexer *lexer, int32_t *next) {
  int32_t first = lexer->lookahead;
  if (xid_kind(first) != 2 && !high_surrogate(first))
    return character_start(lexer, false);
  first = take_scalar(lexer);
  if (first < 0) return -1;
  if (take(lexer, '\'')) return CHAR_START;
  if (xid_kind(first) != 2) return -1;
  if (first == 'r' && take(lexer, '#'))
    return raw_name(lexer, next) && *next != '\'' ? LIFETIME_TOKEN : -1;
  Word name = {0};
  add_character(&name, first);
  *next = read_word(lexer, &name, false);
  if (*next == '\'' || *next == '#') return -1;
  if (!strcmp(name.text, "static") || !strcmp(name.text, "_"))
    return SPECIAL_LIFETIME;
  return is_keyword(name.text) ? KEYWORD_LIFETIME : LIFETIME_TOKEN;
}

static int raw_hash_count(TSLexer *lexer) {
  int hashes = 0;
  while (take(lexer, '#'))
    if (++hashes > UINT8_MAX) return -1;
  return hashes;
}

static bool take_hashes(TSLexer *lexer, unsigned count) {
  for (unsigned i = 0; i < count; ++i)
    if (!take(lexer, '#')) return false;
  return true;
}

static int
raw_part(TSLexer *lexer, unsigned hashes, int content, bool mark_token) {
  bool any = false;
  while (has_character(lexer)) {
    if (lexer->lookahead == '"') {
      if (mark_token && any) lexer->mark_end(lexer);
      advance(lexer);
      if (mark_token && !any) lexer->mark_end(lexer);
      if (take_hashes(lexer, hashes)) return any ? content : RAW_CLOSE_QUOTE;
    } else if (take(lexer, '\r')) {
      if (!take(lexer, '\n')) return -1;
    } else {
      if (
        (content == RAW_BYTE_STRING_CONTENT && lexer->lookahead > 127) ||
        (content == RAW_C_STRING_CONTENT && !lexer->lookahead)
      )
        return -1;
      if (take_scalar(lexer) < 0) return -1;
    }
    any = true;
  }
  return -1;
}

static int raw_prefix(TSLexer *lexer, int start, bool mark_token) {
  if (mark_token) lexer->mark_end(lexer);
  int hashes = raw_hash_count(lexer);
  if (hashes < 0) return -1;
  if (!take(lexer, '"')) {
    if (hashes != 1 || start != RAW_STRING_START) return -1;
    if (mark_token) lexer->mark_end(lexer);
    int32_t next;
    return raw_name(lexer, &next) ? RAW_IDENTIFIER : -1;
  }
  int content = start == RAW_BYTE_STRING_START ? RAW_BYTE_STRING_CONTENT
    : start == RAW_C_STRING_START              ? RAW_C_STRING_CONTENT
                                               : RAW_STRING_CONTENT;
  if (raw_part(lexer, (unsigned)hashes, content, false) < 0) return -1;
  return start;
}

static bool starts_generic_parameters(TSLexer *lexer) {
  if (!skip_trivia(lexer) || !take(lexer, '<') || !skip_trivia(lexer))
    return false;
  if (take(lexer, '\'')) {
    int32_t next = -1;
    after_apostrophe(lexer, &next);
    return next < 0 || !skip_trivia(lexer) || lexer->lookahead != '+';
  }
  int32_t c = lexer->lookahead;
  Word word = {0};
  if (!word_start(lexer, &word)) return c == '>' || c == '#';
  int32_t next = read_word(lexer, &word, false);
  if (!strcmp(word.text, "const")) return true;
  if (!strcmp(word.text, "r") && next == '#') {
    advance(lexer);
    next = read_word(lexer, &word, false);
  }
  return next >= 0 &&
    skip_trivia(lexer) &&
    (lexer->lookahead == '>' ||
      lexer->lookahead == ',' ||
      lexer->lookahead == '=' ||
      lexer->lookahead == '?' ||
      (take(lexer, ':') && lexer->lookahead != ':'));
}

static bool starts_visibility_restriction(TSLexer *lexer) {
  if (!skip_trivia(lexer) || !take(lexer, '(') || !skip_trivia(lexer))
    return false;
  Word word = {0};
  int32_t next = read_word(lexer, &word, false);
  return !strcmp(word.text, "in") ||
    (next >= 0 &&
      visibility_keyword(word.text) &&
      skip_trivia(lexer) &&
      lexer->lookahead == ')');
}

static int raw_start(const char *prefix) {
  if (!strcmp(prefix, "r")) return RAW_STRING_START;
  if (!strcmp(prefix, "br")) return RAW_BYTE_STRING_START;
  return strcmp(prefix, "cr") ? -1 : RAW_C_STRING_START;
}

static bool skip_tree_atom(TSLexer *lexer) {
  if (take(lexer, '/'))
    return (lexer->lookahead != '/' && lexer->lookahead != '*') ||
      after_slash(lexer, false) >= 0;
  if (take(lexer, '"')) return string_start(lexer, STRING_START) >= 0;
  if (take(lexer, '\'')) {
    int32_t next;
    int kind = after_apostrophe(lexer, &next);
    if (kind != CHAR_START) return kind >= 0;
  } else if (xid_kind(lexer->lookahead) || high_surrogate(lexer->lookahead)) {
    Word word = {0};
    int32_t next = read_word(lexer, &word, false);
    int start = raw_start(word.text);
    if (start >= 0 && (next == '"' || next == '#'))
      return raw_prefix(lexer, start, false) >= 0;
    if (next != '\'' || strcmp(word.text, "b")) return true;
    advance(lexer);
    if (character_start(lexer, true) < 0) return false;
  } else {
    advance(lexer);
    return true;
  }
  while (xid_kind(lexer->lookahead)) advance(lexer);
  return true;
}

static bool generic_angle(TSLexer *lexer) {
  advance(lexer);
  take(lexer, '<');
  return lexer->lookahead != '=';
}

static bool opening_angle(TSLexer *lexer) {
  if (!take(lexer, '<') || lexer->lookahead == '-') return false;
  take(lexer, '<');
  return lexer->lookahead != '=';
}

static bool is_closer(int32_t c) {
  return c == ')' || c == ']' || c == '}';
}

static int32_t closing_delimiter(int32_t open) {
  switch (open) {
    case '(':
      return ')';
    case '[':
      return ']';
    case '{':
      return '}';
    default:
      return 0;
  }
}

static bool path_segment(TSLexer *lexer) {
  Word word = {0};
  if (!word_start(lexer, &word) || read_word(lexer, &word, false) < 0)
    return false;
  if (strcmp(word.text, "r") || !take(lexer, '#'))
    return !is_keyword(word.text) || path_keyword(word.text);
  int32_t next;
  return raw_name(lexer, &next) && next >= 0;
}

static bool macro_path_tail(TSLexer *lexer) {
  for (;;) {
    if (!skip_trivia(lexer) || !path_segment(lexer) || !skip_trivia(lexer))
      return false;
    if (take(lexer, '!'))
      return skip_trivia(lexer) && closing_delimiter(lexer->lookahead);
    if (!take(lexer, ':') || !take(lexer, ':')) return false;
  }
}

static int repetition_open(TSLexer *lexer) {
  advance(lexer);
  lexer->mark_end(lexer);
  size_t depth = 0;
  while (!lexer->eof(lexer)) {
    int32_t c = lexer->lookahead;
    if (take(lexer, '$')) {
      if (skip_trivia(lexer) && lexer->lookahead == '(') return REPETITION_OPEN;
      continue;
    }
    if (closing_delimiter(c)) ++depth;
    else if (is_closer(c)) {
      if (!depth) return c == ')' ? REPETITION_OPEN : -1;
      --depth;
    } else {
      if (!skip_tree_atom(lexer)) return REPETITION_OPEN;
      continue;
    }
    advance(lexer);
  }
  return -1;
}

static int
nested_tree_start(TSLexer *lexer, int start_token, bool inside_enclosing_tree) {
  int32_t parent_close = start_token == NESTED_IN_PAREN ? ')'
    : start_token == NESTED_IN_BRACKET                  ? ']'
                                                        : '}';
  int32_t child_close = closing_delimiter(lexer->lookahead);
  lexer->mark_end(lexer);
  if (inside_enclosing_tree && child_close == parent_close) return -1;
  advance(lexer);
  size_t parent_count = 1;
  size_t inner_depth = 0;
  bool child_has_group = false;
  while (!lexer->eof(lexer)) {
    int32_t c = lexer->lookahead;
    int32_t close = closing_delimiter(c);
    if (close) {
      if (child_close == parent_close) {
        ++parent_count;
        child_close = close;
        child_has_group = false;
      } else {
        ++inner_depth;
        child_has_group = true;
      }
    } else if (is_closer(c)) {
      if (inner_depth) --inner_depth;
      else if (c == child_close) {
        if (--parent_count == 0) return start_token;
        child_close = parent_close;
      } else {
        if (c != parent_close) return start_token;
        advance(lexer);
        if (!skip_trivia(lexer) || !take(lexer, child_close))
          return start_token;
        if (inside_enclosing_tree) return -1;
        bool keep_enclosing = parent_count > 1 && !child_has_group;
        while (--parent_count)
          if (!skip_trivia(lexer) || !take(lexer, parent_close))
            return start_token;
        if (skip_trivia(lexer) && lexer->lookahead == parent_close)
          return start_token;
        return keep_enclosing ? ENCLOSING_TREE_START : -1;
      }
    } else {
      if (!skip_tree_atom(lexer)) return start_token;
      continue;
    }
    advance(lexer);
  }
  return start_token;
}

static bool digits(TSLexer *lexer, int base) {
  bool any = false;
  while (lexer->lookahead == '_' || digit_value(lexer->lookahead) < base) {
    any |= lexer->lookahead != '_';
    advance(lexer);
  }
  return any;
}

static int number(TSLexer *lexer, bool field_name) {
  int base = 10, kind = INTEGER_DIGITS;
  if (take(lexer, '0')) {
    if (take(lexer, 'x')) {
      base = 16;
      kind = HEX_PREFIX;
    } else if (take(lexer, 'o')) {
      base = 8;
      kind = OCTAL_PREFIX;
    } else if (take(lexer, 'b')) {
      base = 2;
      kind = BINARY_PREFIX;
    }
    if (base != 10 && !field_name) lexer->mark_end(lexer);
  }
  if (base == 10 && !field_name) {
    while (digit_value(lexer->lookahead) < 10) advance(lexer);
    lexer->mark_end(lexer);
  }
  if (!digits(lexer, base) && base != 10) return -1;
  if (digit_value(lexer->lookahead) < 10) return -1;
  if (field_name) {
    lexer->mark_end(lexer);
    return xid_kind(peek_scalar(lexer)) ? -1 : NUMERIC_FIELD_NAME;
  }
  if (take(lexer, '.')) {
    if (digit_value(lexer->lookahead) > 9) {
      int32_t c = peek_scalar(lexer);
      if (c == '.' || xid_kind(c) == 2) return kind;
      return base == 10 ? FLOAT_DIGITS : -1;
    }
    if (base != 10) return -1;
    kind = FLOAT_DIGITS;
    digits(lexer, 10);
  }
  if (take(lexer, 'e') || take(lexer, 'E')) {
    if (base != 10) return -1;
    if (lexer->lookahead == '+' || lexer->lookahead == '-') advance(lexer);
    if (!digits(lexer, 10)) return -1;
    kind = FLOAT_DIGITS;
  }
  return kind;
}

static bool prefix_delimiter(int32_t c) {
  return c == '#' || c == '\'' || c == '"';
}

static bool else_word(const Word *word, int32_t next) {
  return !strcmp(word->text, "else") && !prefix_delimiter(next);
}

static uint8_t after_brace(TSLexer *lexer) {
  if (!skip_trivia(lexer)) return BRACE_ENDS;
  int32_t c = lexer->lookahead;
  if (c == '?' || (take(lexer, '.') && lexer->lookahead != '.'))
    return BRACE_IN_VALUE;
  if (c != 'e') return BRACE_ENDS;
  Word word = {0};
  return else_word(&word, read_word(lexer, &word, false)) ? BRACE_BEFORE_ELSE
                                                          : BRACE_ENDS;
}

static int word_token(
  const Scanner *state,
  TSLexer *lexer,
  const bool *valid,
  Word *word
) {
  const bool recovering = valid[ERROR_SENTINEL];
  lexer->mark_end(lexer);
  int32_t next = read_word(lexer, word, true);
  int raw = raw_start(word->text);
  if (raw >= 0 && (next == '"' || next == '#'))
    return raw_prefix(lexer, raw, true);
  if (next == '"' && (!strcmp(word->text, "b") || !strcmp(word->text, "c"))) {
    advance(lexer);
    return string_start(
      lexer,
      word->text[0] == 'b' ? BYTE_STRING_START : C_STRING_START
    );
  }
  if (next == '\'' && !strcmp(word->text, "b")) {
    advance(lexer);
    return character_start(lexer, true);
  }
  if (!strcmp(word->text, "break") && valid[BREAK_BEFORE_BODY] && !recovering)
    return next >= 0 && before_block(lexer) ? BREAK_BEFORE_BODY : -1;
  if (
    valid[LET_ELSE] &&
    state->after_brace != BRACE_BEFORE_ELSE &&
    else_word(word, next)
  )
    return LET_ELSE;
  return word->supplementary && valid[SPLIT_WORD] ? SPLIT_WORD : -1;
}

static bool joins(int kind, int32_t c) {
  switch (kind) {
    case LESS_THAN:
      return c == '=' || c == '<' || c == '-';
    case RANGE_DOTS_END:
      return c == '=' || c == '.';
    case EQUALS:
      return c == '=' || c == '>';
    case POUND:
      return c == '#' || c == '"';
    default:
      return c == '=';
  }
}

static int single(TSLexer *lexer, int kind) {
  advance(lexer);
  lexer->mark_end(lexer);
  return joins(kind, lexer->lookahead) ? -1 : kind;
}

static int greater_than(Scanner *state, TSLexer *lexer, const bool *valid) {
  advance(lexer);
  lexer->mark_end(lexer);
  int kind = GREATER_THAN;
  if (!state->single_angle) {
    if (take(lexer, '>'))
      kind = take(lexer, '=') ? SHIFT_RIGHT_ASSIGN : SHIFT_RIGHT;
    else if (take(lexer, '=')) kind = GREATER_EQUAL;
  }
  bool split = kind != GREATER_THAN && !valid[kind] && valid[GREATER_THAN];
  state->single_angle = split && kind == SHIFT_RIGHT;
  if (!split) return marked(lexer, kind);
  return kind == GREATER_EQUAL && joins(EQUALS, lexer->lookahead)
    ? -1
    : GREATER_THAN;
}

static int quoted_part(Scanner *state, TSLexer *lexer, const bool *valid) {
  if (valid[RAW_OPEN_QUOTE]) {
    int hashes = raw_hash_count(lexer);
    if (hashes < 0 || lexer->lookahead != '"') return -1;
    state->raw_hashes = (uint8_t)hashes;
    if (hashes) return RAW_OPEN_HASHES;
    advance(lexer);
    return RAW_OPEN_QUOTE;
  }
  if (valid[RAW_CLOSE_QUOTE]) {
    int content = valid[RAW_BYTE_STRING_CONTENT] ? RAW_BYTE_STRING_CONTENT
      : valid[RAW_C_STRING_CONTENT]              ? RAW_C_STRING_CONTENT
                                                 : RAW_STRING_CONTENT;
    return raw_part(lexer, state->raw_hashes, content, true);
  }
  if (valid[RAW_CLOSE_HASHES]) {
    uint8_t hashes = state->raw_hashes;
    state->raw_hashes = 0;
    return hashes && take_hashes(lexer, hashes) ? RAW_CLOSE_HASHES : -1;
  }
  if (valid[ESCAPE_OPEN_BRACE] && take(lexer, '{')) return ESCAPE_OPEN_BRACE;
  if (valid[ESCAPE_CLOSE_BRACE] && take(lexer, '}')) return ESCAPE_CLOSE_BRACE;
  if (valid[ESCAPE_SEPARATOR] && take(lexer, '_')) return ESCAPE_SEPARATOR;
  if (valid[HEX_ESCAPE_DIGITS])
    return escape_digits(lexer, false) < 0 ? -1 : HEX_ESCAPE_DIGITS;
  if (valid[UNICODE_ESCAPE_DIGITS]) {
    if (digit_value(lexer->lookahead) == 16) return -1;
    do {
      advance(lexer);
    } while (digit_value(lexer->lookahead) < 16);
    return UNICODE_ESCAPE_DIGITS;
  }
  if (valid[CHAR_CONTENT] || valid[BYTE_CONTENT])
    return character_part(lexer, valid[BYTE_CONTENT], true);
  if (
    valid[STRING_CONTENT] ||
    valid[BYTE_STRING_CONTENT] ||
    valid[C_STRING_CONTENT]
  )
    return string_part(
      lexer,
      valid[BYTE_STRING_CONTENT],
      valid[C_STRING_CONTENT]
    );
  return PASS;
}

static int suffix_kind(const char *suffix, const bool *valid) {
  static const char *const integers[] =
    {"8", "16", "32", "64", "128", "size", NULL};
  static const char *const floats[] = {"16", "32", "64", "128", NULL};
  if (valid[LITERAL_SUFFIX]) return strcmp(suffix, "_") ? LITERAL_SUFFIX : -1;
  if (
    valid[INTEGER_SUFFIX] &&
    (suffix[0] == 'u' || suffix[0] == 'i') &&
    listed(suffix + 1, integers)
  )
    return INTEGER_SUFFIX;
  if (valid[FLOAT_SUFFIX] && suffix[0] == 'f' && listed(suffix + 1, floats))
    return FLOAT_SUFFIX;
  return -1;
}

static int literal_tail(TSLexer *lexer, const bool *valid) {
  int32_t c = lexer->lookahead;
  if (valid[DIGIT_SEPARATOR] && take(lexer, '_'))
    return marked(lexer, DIGIT_SEPARATOR);
  if (valid[DECIMAL_DIGITS] || valid[HEX_DIGITS]) {
    int base = valid[HEX_DIGITS] ? 16 : 10;
    if (digit_value(c) < base) {
      do {
        advance(lexer);
      } while (digit_value(lexer->lookahead) < base);
      return marked(lexer, base == 16 ? HEX_DIGITS : DECIMAL_DIGITS);
    }
  }
  if (valid[EXPONENT_MARKER] && (take(lexer, 'e') || take(lexer, 'E')))
    return marked(lexer, EXPONENT_MARKER);
  if (!valid[LITERAL_END]) return PASS;
  lexer->mark_end(lexer);
  Word suffix = {0};
  if (!word_start(lexer, &suffix)) return LITERAL_END;
  lexer->mark_end(lexer);
  read_word(lexer, &suffix, true);
  return suffix_kind(suffix.text, valid);
}

static int macro_end(const Scanner *state, const bool *valid) {
  if (
    valid[MACRO_VALUE_END] &&
    (!valid[MACRO_ITEM_END] || state->after_brace == BRACE_IN_VALUE)
  )
    return MACRO_VALUE_END;
  return valid[MACRO_ITEM_END] ? MACRO_ITEM_END : PASS;
}

static int path_separator(TSLexer *lexer, const bool *valid) {
  advance(lexer);
  lexer->mark_end(lexer);
  return valid[MACRO_PATH_SEPARATOR] && macro_path_tail(lexer)
    ? MACRO_PATH_SEPARATOR
    : -1;
}

static int
path_end(const Scanner *state, TSLexer *lexer, const bool *valid, int end) {
  while (whitespace(lexer->lookahead)) lexer->advance(lexer, true);
  bool commented = lexer->lookahead == '/';
  if (!skip_trivia(lexer)) return end;
  int32_t c = lexer->lookahead;
  if (c == '(') return -1;
  if (take(lexer, ':')) {
    if (lexer->lookahead != ':') return end;
    return commented ? -1 : path_separator(lexer, valid);
  }
  if (end == VALUE_PATH_END) return c == '{' ? -1 : end;
  if (c == '<')
    return valid[GENERIC_ARGS_START] && generic_angle(lexer)
      ? GENERIC_ARGS_START
      : end;
  if (take(lexer, '!')) return lexer->lookahead == '=' ? end : -1;
  if (valid[RAW_IDENTIFIER] && high_surrogate(c)) {
    Word word = {0};
    if (!word_start(lexer, &word)) return end;
    return commented ? -1 : word_token(state, lexer, valid, &word);
  }
  if (valid[RAW_IDENTIFIER] && (c == '?' || xid_kind(c) == 2)) {
    if (c == 'w')
      return take_word(lexer, (const char *const[]){"where", NULL}) ? end : -1;
    return commented ? -1 : PASS;
  }
  return c == '+' || (take(lexer, '-') && lexer->lookahead == '>') ? -1 : end;
}

static int jump_end(TSLexer *lexer) {
  bool trivia = skip_trivia(lexer);
  if (trivia && take(lexer, '\'')) {
    int32_t next = -1;
    trivia = after_apostrophe(lexer, &next) == LIFETIME_TOKEN &&
      next >= 0 &&
      skip_trivia(lexer);
  }
  return trivia && opening_angle(lexer) ? JUMP_ANGLE_END : WORD_END;
}

static int keyword_end(TSLexer *lexer, const bool *valid) {
  if (valid[RECEIVER_END])
    return skip_trivia(lexer) && take(lexer, ':') && lexer->lookahead == ':'
      ? WORD_END
      : RECEIVER_END;
  if (valid[JUMP_ANGLE_END]) return jump_end(lexer);
  if (valid[NON_GENERIC_HEAD])
    return starts_generic_parameters(lexer) ? WORD_END : NON_GENERIC_HEAD;
  if (valid[UNRESTRICTED_PUB_END])
    return starts_visibility_restriction(lexer) ? WORD_END
                                                : UNRESTRICTED_PUB_END;
  return WORD_END;
}

static bool full_range_ends(TSLexer *lexer, int32_t c) {
  switch (c) {
    case ',':
    case ';':
    case '=':
    case '+':
    case '%':
    case '^':
    case '>':
    case '?':
      return true;
    case '<':
      return lexer->lookahead == '=';
    case '.':
      advance(lexer);
      return lexer->lookahead != '.';
    case '!':
    case '*':
    case '-':
    case '&':
    case '|':
      advance(lexer);
      return lexer->lookahead == '=';
    default:
      if (xid_kind(c) == 2)
        return take_word(
          lexer,
          (const char *const[]){"as", "else", "in", NULL}
        );
      return is_closer(c) || lexer->eof(lexer);
  }
}

static int range_end(TSLexer *lexer, const bool *valid, int start) {
  bool trivia = skip_trivia(lexer);
  int32_t c = lexer->lookahead;
  if (trivia && c == '{')
    return start == VALUE_RANGE_END_START ? start : CONDITION_BODY_START;
  bool angle = trivia && c == '<' && opening_angle(lexer);
  if (angle && valid[RANGE_ANGLE_END]) return RANGE_ANGLE_END;
  return valid[FULL_RANGE_END] && (!trivia || full_range_ends(lexer, c))
    ? FULL_RANGE_END
    : start;
}

static int line_part(TSLexer *lexer, bool newline) {
  bool text = false;
  while (has_character(lexer)) {
    if (lexer->lookahead == '\r' || lexer->lookahead == '\n') {
      lexer->mark_end(lexer);
      take(lexer, '\r');
      if (lexer->lookahead == '\n') {
        if (text) return LINE_TEXT;
        if (!newline) return LINE_END;
        advance(lexer);
        return marked(lexer, COMMENT_NEWLINE);
      }
    } else if (take_scalar(lexer) < 0) return -1;
    text = true;
  }
  return marked(lexer, text ? LINE_TEXT : LINE_END);
}

static int block_part(TSLexer *lexer) {
  bool text = false;
  while (has_character(lexer)) {
    int32_t c = lexer->lookahead;
    if (c == '/' || c == '*') lexer->mark_end(lexer);
    if (take_scalar(lexer) < 0) return -1;
    if ((c == '/' && take(lexer, '*')) || (c == '*' && take(lexer, '/'))) {
      if (text) return BLOCK_TEXT;
      return marked(lexer, c == '/' ? NESTED_BLOCK_START : BLOCK_END);
    }
    text = true;
  }
  return -1;
}

static int lookahead_marker(Scanner *state, TSLexer *lexer, const bool *valid) {
  lexer->mark_end(lexer);
  if (valid[RANGE_DOTS_END])
    return joins(RANGE_DOTS_END, lexer->lookahead) ? -1 : RANGE_DOTS_END;
  if (valid[FILE_START] || valid[SHEBANG_START])
    return is_shebang(lexer) ? SHEBANG_START : FILE_START;
  if (valid[SHEBANG_LINE])
    return take(lexer, '#') && take(lexer, '!') ? marked(lexer, SHEBANG_LINE)
                                                : -1;
  if (valid[TYPE_BOUND_END])
    return path_end(state, lexer, valid, TYPE_BOUND_END);
  if (valid[VALUE_PATH_END])
    return path_end(state, lexer, valid, VALUE_PATH_END);
  if (valid[VALUE_RANGE_END_START])
    return range_end(lexer, valid, VALUE_RANGE_END_START);
  if (valid[RANGE_END_START]) return range_end(lexer, valid, RANGE_END_START);
  if (
    valid[WORD_END] ||
    valid[RECEIVER_END] ||
    valid[JUMP_ANGLE_END] ||
    valid[NON_GENERIC_HEAD]
  ) {
    state->after_brace = BRACE_ENDS;
    int32_t c = lexer->lookahead;
    if (prefix_delimiter(c) || xid_kind(c)) return -1;
    // keyword_end reads nothing before a high surrogate.
    int kind = keyword_end(lexer, valid);
    return high_surrogate(c) && xid_kind(take_scalar(lexer)) ? -1 : kind;
  }
  return PASS;
}

static int syntax_token(TSLexer *lexer, const bool *valid) {
  int32_t c = lexer->lookahead;
  if (valid[CONDITION_END] && (c == '}' || lexer->eof(lexer)))
    return marked(lexer, CONDITION_END);
  if (valid[REPETITION_OPEN] && c == '(') return repetition_open(lexer);
  if (!closing_delimiter(c)) return PASS;
  int nested = valid[NESTED_IN_PAREN] ? NESTED_IN_PAREN
    : valid[NESTED_IN_BRACKET]        ? NESTED_IN_BRACKET
                                      : NESTED_IN_BRACE;
  return valid[nested]
    ? nested_tree_start(lexer, nested, !valid[ENCLOSING_TREE_START])
    : PASS;
}

static int tuple_index(TSLexer *lexer) {
  if (!take(lexer, '0'))
    while (digit_value(lexer->lookahead) < 10) advance(lexer);
  lexer->mark_end(lexer);
  return xid_kind(peek_scalar(lexer)) ? -1 : TUPLE_INDEX;
}

static int apostrophe(TSLexer *lexer, const bool *valid) {
  advance(lexer);
  lexer->mark_end(lexer);
  int32_t next = -1;
  int kind = after_apostrophe(lexer, &next);
  if (kind < 0 && valid[ERROR_SENTINEL]) return CHAR_QUOTE;
  if (
    kind == LIFETIME_TOKEN &&
    valid[BREAK_LABEL_BEFORE_BODY] &&
    !valid[ERROR_SENTINEL] &&
    next >= 0 &&
    before_block(lexer)
  )
    return BREAK_LABEL_BEFORE_BODY;
  return kind;
}

static int source_token(Scanner *state, TSLexer *lexer, const bool *valid) {
  const bool recovering = valid[ERROR_SENTINEL];
  int32_t c = lexer->lookahead;
  switch (c) {
    case '<':
      if (recovering || !valid[GENERIC_ARGS_START])
        return single(lexer, LESS_THAN);
      lexer->mark_end(lexer);
      return generic_angle(lexer) ? GENERIC_ARGS_START : -1;
    case '>':
      return greater_than(state, lexer, valid);
    case '=':
      return single(lexer, EQUALS);
    case '#':
      return single(lexer, POUND);
    case '!':
      return recovering ? -1 : single(lexer, BANG);
    case ':':
      advance(lexer);
      if (lexer->lookahead != ':') return marked(lexer, COLON);
      return recovering ? -1 : path_separator(lexer, valid);
    case '/': {
      advance(lexer);
      int kind = after_slash(lexer, true);
      return kind == SLASH ? marked(lexer, kind) : kind;
    }
    case '}':
      if (recovering || !valid[RBRACE]) return -1;
      advance(lexer);
      lexer->mark_end(lexer);
      state->after_brace = after_brace(lexer);
      return RBRACE;
    case '\'':
      return apostrophe(lexer, valid);
    case '"':
      if (!valid[STRING_START]) return -1;
      advance(lexer);
      lexer->mark_end(lexer);
      return string_start(lexer, STRING_START);
    default:
      if (digit_value(c) > 9) {
        Word word = {0};
        return word_start(lexer, &word) ? word_token(state, lexer, valid, &word)
                                        : -1;
      }
      if (valid[INTEGER_DIGITS]) return number(lexer, false);
      return valid[TUPLE_INDEX] ? tuple_index(lexer)
                                : number(lexer, valid[NUMERIC_FIELD_NAME]);
  }
}

void *tree_sitter_rust_external_scanner_create(void) {
  return ts_calloc(1, sizeof(Scanner));
}
void tree_sitter_rust_external_scanner_destroy(void *payload) {
  ts_free(payload);
}
unsigned
tree_sitter_rust_external_scanner_serialize(void *payload, char *buffer) {
  const Scanner *state = payload;
  if (!state) return 0;
  buffer[0] = (char)(state->after_brace |
    (state->in_string << 2) |
    (state->in_char << 3) |
    (state->single_angle << 4));
  buffer[1] = (char)state->raw_hashes;
  return state->raw_hashes ? 2 : buffer[0] != 0;
}
void tree_sitter_rust_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  Scanner *state = payload;
  if (!state) return;
  memset(state, 0, sizeof(*state));
  if (!length) return;
  unsigned char flags = (unsigned char)buffer[0];
  state->after_brace = flags & 3;
  state->in_string = flags & 4;
  state->in_char = flags & 8;
  state->single_angle = flags & 16;
  if (length > 1) state->raw_hashes = (uint8_t)buffer[1];
}

bool tree_sitter_rust_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  Scanner blank = {0};
  Scanner *state = payload ? payload : &blank;
  const bool recovering = valid[ERROR_SENTINEL];
  if (valid[STRING_CLOSE_QUOTE] && (!recovering || state->in_string)) {
    if (take(lexer, '"')) {
      state->in_string = false;
      return emit(lexer, valid, STRING_CLOSE_QUOTE);
    }
    // Skipping trivia here could mask an invalid string character.
    if (recovering) return false;
  }
  if (valid[CHAR_QUOTE] && (!recovering || state->in_char)) {
    state->in_char = false;
    return take(lexer, '\'') && emit(lexer, valid, CHAR_QUOTE);
  }
  int kind = PASS;
  if (!recovering) {
    if (valid[LINE_END])
      return emit_marked(
        lexer,
        valid,
        line_part(lexer, valid[COMMENT_NEWLINE])
      );
    if (valid[BLOCK_END]) return emit_marked(lexer, valid, block_part(lexer));
    kind = quoted_part(state, lexer, valid);
    if (kind == PASS) kind = macro_end(state, valid);
    if (kind != PASS) return emit(lexer, valid, kind);
    kind = literal_tail(lexer, valid);
    if (kind == PASS) kind = lookahead_marker(state, lexer, valid);
    if (kind != PASS) return emit_marked(lexer, valid, kind);
  }
  while (whitespace(lexer->lookahead)) lexer->advance(lexer, true);
  if (!recovering) kind = syntax_token(lexer, valid);
  if (kind != PASS) return emit_marked(lexer, valid, kind);
  kind = source_token(state, lexer, valid);
  if (!emit_marked(lexer, valid, kind)) return false;
  switch (kind) {
    case LINE_COMMENT:
    case BLOCK_COMMENT:
    case RBRACE:
      return true;
    case STRING_START:
    case BYTE_STRING_START:
    case C_STRING_START:
      state->in_string = true;
      break;
    case CHAR_START:
    case BYTE_START:
      state->in_char = true;
      break;
    default:
      break;
  }
  state->after_brace = BRACE_ENDS;
  return true;
}
