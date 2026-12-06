#include "tree_sitter/parser.h"
#include "tokens.h"
#include "tree_sitter/alloc.h"
#include <string.h>

typedef struct {
  bool brace_before_else;
  bool in_string;
  bool in_char;
  bool single_punctuation;
  uint8_t raw_hashes;
} Scanner;

static void advance(TSLexer *lexer) {
  lexer->advance(lexer, false);
}

static bool is_scalar(int32_t c) {
  return (uint32_t)c <= 0x10ffff && (c < 0xd800 || c > 0xdfff);
}

static bool has_character(TSLexer *lexer) {
  int32_t c = lexer->lookahead;
  return c ? is_scalar(c) : !lexer->eof(lexer);
}

static void include_lookahead(TSLexer *lexer, bool at_token_end) {
  if (lexer->lookahead <= 127) return;
  if (at_token_end) lexer->mark_end(lexer);
  advance(lexer);
}

static bool emit(TSLexer *lexer, const bool *valid, int symbol) {
  if (symbol < 0 || !valid[symbol]) return false;
  lexer->result_symbol = (TSSymbol)symbol;
  return true;
}

static bool emit_marked(TSLexer *lexer, const bool *valid, int symbol) {
  if (!emit(lexer, valid, symbol)) return false;
  include_lookahead(lexer, false);
  return true;
}

static bool take(TSLexer *lexer, int32_t c) {
  if (lexer->lookahead != c) return false;
  advance(lexer);
  return true;
}

static bool whitespace(int32_t c) {
  return (c >= 9 && c <= 13) ||
    c == 32 ||
    c == 0x85 ||
    c == 0x200e ||
    c == 0x200f ||
    c == 0x2028 ||
    c == 0x2029;
}

static int line_comment(TSLexer *lexer, bool mark_token) {
  int kind = LINE_COMMENT;
  if (take(lexer, '!')) kind = INNER_LINE_DOC;
  else if (take(lexer, '/') && lexer->lookahead != '/') kind = OUTER_LINE_DOC;
  while (has_character(lexer) && lexer->lookahead != '\n') {
    if (lexer->lookahead != '\r') {
      advance(lexer);
      continue;
    }
    if (mark_token && kind == LINE_COMMENT) lexer->mark_end(lexer);
    advance(lexer);
    if (lexer->lookahead == '\n') {
      if (kind == LINE_COMMENT) return kind;
      break;
    }
    if (kind != LINE_COMMENT) return -1;
  }
  if (kind != LINE_COMMENT) take(lexer, '\n');
  else if (mark_token) lexer->mark_end(lexer);
  return kind;
}

static int block_comment(TSLexer *lexer) {
  int kind = BLOCK_COMMENT;
  size_t depth = 1;
  if (take(lexer, '!')) kind = INNER_BLOCK_DOC;
  else if (take(lexer, '*')) {
    if (take(lexer, '/')) return BLOCK_COMMENT;
    if (lexer->lookahead != '*') kind = OUTER_BLOCK_DOC;
  }
  while (depth && has_character(lexer)) {
    if (take(lexer, '/')) {
      if (take(lexer, '*')) ++depth;
    } else if (take(lexer, '*')) {
      if (take(lexer, '/')) --depth;
    } else if (kind != BLOCK_COMMENT && take(lexer, '\r')) {
      if (!take(lexer, '\n')) return -1;
    } else advance(lexer);
  }
  return depth ? -1 : kind;
}

static int after_slash(TSLexer *lexer, bool mark_token) {
  if (take(lexer, '/')) return line_comment(lexer, mark_token);
  if (take(lexer, '*')) return block_comment(lexer);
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
  lexer->mark_end(lexer);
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

static void read_word(TSLexer *lexer, char *buffer, size_t size, size_t used) {
  while (xid_kind(lexer->lookahead)) {
    if (used < size - 1)
      buffer[used++] = lexer->lookahead < 128 ? (char)lexer->lookahead : '?';
    advance(lexer);
  }
  buffer[used] = 0;
}

static int literal_suffix(TSLexer *lexer, int kind, int base) {
  if (xid_kind(lexer->lookahead) != 2) return kind;
  char name[8];
  read_word(lexer, name, sizeof(name), 0);
  if (!strcmp(name, "_")) return -1;
  if (base == 10 && (!strcmp(name, "f32") || !strcmp(name, "f64"))) return kind;
  if (base && kind != FLOAT_DIGITS && (name[0] == 'u' || name[0] == 'i')) {
    const char *width = name + 1;
    if (
      !strcmp(width, "8") ||
      !strcmp(width, "16") ||
      !strcmp(width, "32") ||
      !strcmp(width, "64") ||
      !strcmp(width, "128") ||
      !strcmp(width, "size")
    )
      return kind;
  }
  return MACRO_INTEGER_DIGITS + (kind - INTEGER_DIGITS);
}

static int raw_name(TSLexer *lexer, bool lifetime) {
  if (xid_kind(lexer->lookahead) != 2) return -1;
  char spelling[sizeof("super") + 1];
  read_word(lexer, spelling, sizeof(spelling), 0);
  if (
    !strcmp(spelling, "_") ||
    !strcmp(spelling, "self") ||
    !strcmp(spelling, "Self") ||
    !strcmp(spelling, "super") ||
    !strcmp(spelling, "crate")
  )
    return -1;
  if (lifetime && lexer->lookahead == '\'') return -1;
  return lifetime ? LIFETIME_TOKEN : RAW_IDENTIFIER;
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
    if (!is_scalar(value)) return -1;
    if (!take(lexer, '}')) {
      // The literal can retain the scalar and let the grammar report a missing brace.
      int32_t quote = simple == CHAR_ESCAPE ? '\'' : '"';
      if (lexer->lookahead != quote) return -1;
    }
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
  advance(lexer);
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
    } else advance(lexer);
    any = true;
  }
  if (!any) return -1;
  if (byte) return BYTE_STRING_CONTENT;
  return c_string ? C_STRING_CONTENT : STRING_CONTENT;
}

static int string_start(TSLexer *lexer, int kind) {
  while (!lexer->eof(lexer)) {
    if (take(lexer, '"')) return literal_suffix(lexer, kind, 0);
    if (take(lexer, '\\') && lexer->eof(lexer)) break;
    advance(lexer);
  }
  return -1;
}

static int after_apostrophe(TSLexer *lexer) {
  int32_t first = lexer->lookahead;
  if (xid_kind(first) != 2) return character_start(lexer, false);
  advance(lexer);
  if (take(lexer, '\'')) return CHAR_START;
  if (first == 'r' && take(lexer, '#')) return raw_name(lexer, true);
  char name[12] = {first < 128 ? (char)first : '?'};
  read_word(lexer, name, sizeof(name), 1);
  if (lexer->lookahead == '\'' || lexer->lookahead == '#') return -1;
  if (!strcmp(name, "static") || !strcmp(name, "_")) return SPECIAL_LIFETIME;
  for (size_t i = 0; i < sizeof(keywords) / sizeof(*keywords); ++i) {
    if (!strcmp(name, keywords[i])) return KEYWORD_LIFETIME;
  }
  return LIFETIME_TOKEN;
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
      advance(lexer);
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
    int name = raw_name(lexer, false);
    if (mark_token) lexer->mark_end(lexer);
    return name;
  }
  int content = start == RAW_BYTE_STRING_START ? RAW_BYTE_STRING_CONTENT
    : start == RAW_C_STRING_START              ? RAW_C_STRING_CONTENT
                                               : RAW_STRING_CONTENT;
  if (raw_part(lexer, (unsigned)hashes, content, false) < 0) return -1;
  return literal_suffix(lexer, start, 0);
}

static bool skip_tree_atom(TSLexer *lexer) {
  if (take(lexer, '/'))
    return (lexer->lookahead != '/' && lexer->lookahead != '*') ||
      after_slash(lexer, false) >= 0;
  if (take(lexer, '"')) return string_start(lexer, STRING_START) >= 0;
  if (take(lexer, '\'')) {
    int kind = after_apostrophe(lexer);
    if (kind != CHAR_START) return kind >= 0;
  } else if (xid_kind(lexer->lookahead)) {
    char word[4];
    read_word(lexer, word, sizeof(word), 0);
    if (lexer->lookahead == '"' || lexer->lookahead == '#') {
      if (!strcmp(word, "r"))
        return raw_prefix(lexer, RAW_STRING_START, false) >= 0;
      if (!strcmp(word, "br"))
        return raw_prefix(lexer, RAW_BYTE_STRING_START, false) >= 0;
      if (!strcmp(word, "cr"))
        return raw_prefix(lexer, RAW_C_STRING_START, false) >= 0;
    }
    if (strcmp(word, "b") || !take(lexer, '\'')) return true;
    if (character_start(lexer, true) < 0) return false;
  } else {
    advance(lexer);
    return true;
  }
  while (xid_kind(lexer->lookahead)) advance(lexer);
  return true;
}

static bool opening_angle(TSLexer *lexer) {
  if (!take(lexer, '<') || lexer->lookahead == '-') return false;
  take(lexer, '<');
  return lexer->lookahead != '=';
}

static bool before_jump_angle(TSLexer *lexer) {
  if (!skip_trivia(lexer)) return false;
  if (
    take(lexer, '\'') &&
    (after_apostrophe(lexer) != LIFETIME_TOKEN || !skip_trivia(lexer))
  )
    return false;
  return opening_angle(lexer);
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
        // A stray closer can still precede the complete, ordered closing sequence.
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

// Reports whether a pattern and then a guard or `=>` follow a block-like match
// arm value. Delimited tokens inside a type argument or macro invocation
// can contain unrelated guards and arrows.
static bool arm_follows(TSLexer *lexer) {
  size_t depth = 0;
  size_t tree = 0;
  size_t angles = 0;
  bool operand = false;
  bool word = false;
  bool bang = false;
  for (;;) {
    if (!skip_trivia(lexer) && !depth) return false;
    if (lexer->eof(lexer)) return false;
    int32_t c = lexer->lookahead;
    bool opaque = (tree && depth >= tree) || (angles && depth);
    if (closing_delimiter(c)) {
      if (c == '{' && !depth && !angles && !operand && !bang) return false;
      if (bang) tree = depth + 1;
      ++depth;
    } else if (is_closer(c)) {
      if (!depth) return false;
      if (--depth < tree) tree = 0;
    } else if (!opaque && take(lexer, 'i')) {
      if (take(lexer, 'f') && !xid_kind(lexer->lookahead))
        return !depth && !angles && operand;
      while (xid_kind(lexer->lookahead)) advance(lexer);
      operand = word = true;
      bang = false;
      continue;
    } else if (opaque || xid_kind(c) || c == '\'' || c == '"') {
      if (!skip_tree_atom(lexer)) return false;
      operand = true;
      word = xid_kind(c) == 2;
      bang = false;
      continue;
    } else if (take(lexer, '=')) {
      if (lexer->lookahead == '>') return !depth && !angles;
      operand = word = bang = false;
      continue;
    } else if (!angles && take(lexer, '!')) {
      if (!word || lexer->lookahead == '=') return false;
      bang = true;
      operand = word = false;
      continue;
    } else if (take(lexer, '-')) {
      take(lexer, '>');
      operand = word = bang = false;
      continue;
    } else if (!depth) {
      if (c == ';' || (c == ',' && !angles)) return false;
      if (c == '<') {
        if (operand && !angles) return false;
        ++angles;
      } else if (c == '>') {
        if (!angles) return false;
        --angles;
        advance(lexer);
        operand = true;
        word = bang = false;
        continue;
      }
    }
    operand = is_closer(c);
    word = bang = false;
    advance(lexer);
  }
}

// Reports whether the next match arm, rather than an operand of the
// block-like arm value, starts after the trivia.
static bool arm_ends(TSLexer *lexer) {
  for (;;) {
    while (whitespace(lexer->lookahead)) advance(lexer);
    if (!take(lexer, '/')) break;
    int kind = after_slash(lexer, false);
    if (kind == OUTER_LINE_DOC || kind == OUTER_BLOCK_DOC) return true;
    if (kind != LINE_COMMENT && kind != BLOCK_COMMENT) return false;
  }
  int32_t c = lexer->lookahead;
  if (xid_kind(c) == 2) {
    char word[4];
    read_word(lexer, word, sizeof(word), 0);
    return strcmp(word, "as") != 0;
  }
  if (take(lexer, '.')) return lexer->lookahead == '.' && arm_follows(lexer);
  if (c == '<' || c == '-' || c == '&' || c == '|' || c == '(' || c == '[')
    return arm_follows(lexer);
  return (c >= '0' && c <= '9') ||
    c == '\'' ||
    c == '"' ||
    c == '#' ||
    c == ':';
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
    if (!digits(lexer, base) && base != 10) return -1;
  } else digits(lexer, 10);
  if (digit_value(lexer->lookahead) < 10) return -1;
  if (field_name) return xid_kind(lexer->lookahead) ? -1 : NUMERIC_FIELD_NAME;
  if (base == 10) lexer->mark_end(lexer);
  if (take(lexer, '.')) {
    if (lexer->lookahead == '.' || xid_kind(lexer->lookahead) == 2) return kind;
    if (base != 10) return -1;
    kind = FLOAT_DIGITS;
    if (!digits(lexer, 10)) return kind;
  }
  if (take(lexer, 'e') || take(lexer, 'E')) {
    if (base != 10) return -1;
    if (lexer->lookahead == '+' || lexer->lookahead == '-') advance(lexer);
    if (!digits(lexer, 10)) return -1;
    kind = FLOAT_DIGITS;
  }
  return literal_suffix(lexer, kind, base);
}

static bool prefix_delimiter(int32_t c) {
  return c == '#' || c == '\'' || c == '"';
}

static bool else_word(TSLexer *lexer) {
  return take(lexer, 'e') &&
    take(lexer, 'l') &&
    take(lexer, 's') &&
    take(lexer, 'e') &&
    !xid_kind(lexer->lookahead) &&
    !prefix_delimiter(lexer->lookahead);
}

static int byte_literal_or_break(TSLexer *lexer, bool check_break) {
  lexer->mark_end(lexer);
  if (take(lexer, '"')) return string_start(lexer, BYTE_STRING_START);
  if (take(lexer, '\'')) return character_start(lexer, true);
  if (!take(lexer, 'r')) return -1;
  if (!check_break || !take(lexer, 'e'))
    return raw_prefix(lexer, RAW_BYTE_STRING_START, true);
  if (!take(lexer, 'a') || !take(lexer, 'k')) return -1;
  return before_block(lexer) ? BREAK_BEFORE_BODY : -1;
}

// A closing angle can consume the first byte of >=, >> or >>=. Keep the
// last byte separate if it could otherwise join the next punctuation token.
static bool
angle_punctuation(Scanner *state, TSLexer *lexer, const bool *valid) {
  bool bounded = state && state->single_punctuation;
  bool greater = lexer->lookahead == '>';
  advance(lexer);
  lexer->mark_end(lexer);
  int kind = greater ? GREATER_THAN : EQUALS;
  if (!bounded) {
    if (greater && take(lexer, '>'))
      kind = take(lexer, '=') ? SHIFT_RIGHT_ASSIGN : SHIFT_RIGHT;
    else if (take(lexer, '=')) kind = greater ? GREATER_EQUAL : EQUAL_EQUAL;
    else if (!greater && take(lexer, '>')) kind = FAT_ARROW;
  }
  if (greater && !valid[kind] && valid[GREATER_THAN]) {
    if (state) state->single_punctuation = kind != SHIFT_RIGHT_ASSIGN;
    lexer->result_symbol = GREATER_THAN;
    return true;
  }
  lexer->mark_end(lexer);
  if (!emit(lexer, valid, kind)) return false;
  if (state) state->single_punctuation = false;
  return true;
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
  buffer[0] = (char)(state->brace_before_else |
    (state->in_string << 1) |
    (state->in_char << 2) |
    (state->single_punctuation << 3));
  if (!state->raw_hashes) return buffer[0] != 0;
  buffer[1] = (char)state->raw_hashes;
  return 2;
}
void tree_sitter_rust_external_scanner_deserialize(
  void *payload,
  const char *buffer,
  unsigned length
) {
  Scanner *state = payload;
  if (!state) return;
  state->brace_before_else = length && (buffer[0] & 1);
  state->in_string = length && (buffer[0] & 2);
  state->in_char = length && (buffer[0] & 4);
  state->single_punctuation = length && (buffer[0] & 8);
  state->raw_hashes = length > 1 ? (uint8_t)buffer[1] : 0;
}

bool tree_sitter_rust_external_scanner_scan(
  void *payload,
  TSLexer *lexer,
  const bool *valid
) {
  Scanner *state = payload;
  const bool recovering = valid[ERROR_SENTINEL];
  if (
    valid[STRING_CLOSE_QUOTE] && (!recovering || (state && state->in_string))
  ) {
    if (take(lexer, '"')) {
      if (state) state->in_string = false;
      lexer->result_symbol = STRING_CLOSE_QUOTE;
      return true;
    }
    // Skipping trivia during recovery could hide an illegal string character.
    if (recovering) return false;
  }
  if (valid[CHAR_QUOTE] && (!recovering || (state && state->in_char))) {
    if (!take(lexer, '\'')) return false;
    if (state) state->in_char = false;
    lexer->result_symbol = CHAR_QUOTE;
    return true;
  }
  if (!recovering) {
    if (valid[FILE_START] || valid[SHEBANG_START]) {
      lexer->mark_end(lexer);
      int start = is_shebang(lexer) ? SHEBANG_START : FILE_START;
      return emit_marked(lexer, valid, start);
    }
    if (valid[SHEBANG_LINE]) {
      if (!take(lexer, '#') || !take(lexer, '!')) return false;
      while (has_character(lexer) && !take(lexer, '\n')) advance(lexer);
      lexer->result_symbol = SHEBANG_LINE;
      return true;
    }
    if (valid[WORD_END] || valid[JUMP_ANGLE_END]) {
      if (prefix_delimiter(lexer->lookahead)) return false;
      if (state) state->brace_before_else = false;
      lexer->mark_end(lexer);
      int end = valid[JUMP_ANGLE_END] && before_jump_angle(lexer)
        ? JUMP_ANGLE_END
        : WORD_END;
      return emit_marked(lexer, valid, end);
    }
    if (valid[RANGE_END_START] || valid[RANGE_ANGLE_END]) {
      lexer->mark_end(lexer);
      bool trivia = skip_trivia(lexer);
      if (trivia && lexer->lookahead == '{') return false;
      int start = trivia && valid[RANGE_ANGLE_END] && opening_angle(lexer)
        ? RANGE_ANGLE_END
        : RANGE_END_START;
      return emit_marked(lexer, valid, start);
    }
    if (valid[RAW_OPEN_HASHES] || valid[RAW_OPEN_QUOTE]) {
      int hashes = raw_hash_count(lexer);
      if (hashes < 0 || lexer->lookahead != '"') return false;
      if (!emit(lexer, valid, hashes ? RAW_OPEN_HASHES : RAW_OPEN_QUOTE))
        return false;
      if (!hashes) advance(lexer);
      if (state) state->raw_hashes = (uint8_t)hashes;
      return true;
    }
    if (valid[RAW_CLOSE_QUOTE]) {
      int content = RAW_STRING_CONTENT;
      if (valid[RAW_BYTE_STRING_CONTENT]) content = RAW_BYTE_STRING_CONTENT;
      if (valid[RAW_C_STRING_CONTENT]) content = RAW_C_STRING_CONTENT;
      unsigned hashes = state ? state->raw_hashes : 0;
      return emit(lexer, valid, raw_part(lexer, hashes, content, true));
    }
    if (valid[RAW_CLOSE_HASHES]) {
      if (
        !state || !state->raw_hashes || !take_hashes(lexer, state->raw_hashes)
      )
        return false;
      state->raw_hashes = 0;
      lexer->result_symbol = RAW_CLOSE_HASHES;
      return true;
    }
    if (valid[ESCAPE_OPEN_BRACE] && take(lexer, '{')) {
      lexer->result_symbol = ESCAPE_OPEN_BRACE;
      return true;
    }
    if (valid[ESCAPE_CLOSE_BRACE]) {
      if (!take(lexer, '}')) return false;
      lexer->result_symbol = ESCAPE_CLOSE_BRACE;
      return true;
    }
    if (valid[HEX_ESCAPE_DIGITS] || valid[UNICODE_ESCAPE_DIGITS]) {
      bool unicode = valid[UNICODE_ESCAPE_DIGITS];
      if (escape_digits(lexer, unicode) < 0) return false;
      lexer->result_symbol =
        unicode ? UNICODE_ESCAPE_DIGITS : HEX_ESCAPE_DIGITS;
      return true;
    }
    if (valid[CHAR_CONTENT] || valid[BYTE_CONTENT]) {
      int part = character_part(lexer, valid[BYTE_CONTENT], true);
      return emit(lexer, valid, part);
    }
    if (
      valid[STRING_CONTENT] ||
      valid[BYTE_STRING_CONTENT] ||
      valid[C_STRING_CONTENT]
    ) {
      int part =
        string_part(lexer, valid[BYTE_STRING_CONTENT], valid[C_STRING_CONTENT]);
      return emit(lexer, valid, part);
    }
    if (
      valid[DECIMAL_DIGITS] &&
      (digit_value(lexer->lookahead) < 10 || lexer->lookahead == '_')
    ) {
      if (!digits(lexer, 10)) return false;
      lexer->result_symbol = DECIMAL_DIGITS;
      return true;
    }
    if (valid[EXPONENT_MARKER] && (take(lexer, 'e') || take(lexer, 'E'))) {
      lexer->result_symbol = EXPONENT_MARKER;
      return true;
    }
    if (valid[LITERAL_END] && xid_kind(lexer->lookahead) != 2) {
      include_lookahead(lexer, true);
      lexer->result_symbol = LITERAL_END;
      return true;
    }
    if (valid[LITERAL_SUFFIX]) {
      if (xid_kind(lexer->lookahead) != 2) return false;
      if (take(lexer, '_') && !xid_kind(lexer->lookahead)) return false;
      while (xid_kind(lexer->lookahead)) advance(lexer);
      include_lookahead(lexer, true);
      lexer->result_symbol = LITERAL_SUFFIX;
      return true;
    }
    // The zero-width token right after the value keeps the lookahead of the
    // decision on the value, so an edit there reparses the arm.
    if (valid[ARM_END] && (!state || !state->brace_before_else)) {
      lexer->mark_end(lexer);
      int end = arm_ends(lexer) ? ARM_END : ARM_CONTINUE;
      return emit_marked(lexer, valid, end);
    }
  }
  while (whitespace(lexer->lookahead)) lexer->advance(lexer, true);
  int kind;
  if (
    !recovering &&
    (valid[NESTED_IN_PAREN] ||
      valid[NESTED_IN_BRACKET] ||
      valid[NESTED_IN_BRACE]) &&
    closing_delimiter(lexer->lookahead)
  ) {
    kind = valid[NESTED_IN_PAREN] ? NESTED_IN_PAREN
      : valid[NESTED_IN_BRACKET]  ? NESTED_IN_BRACKET
                                  : NESTED_IN_BRACE;
    kind = nested_tree_start(lexer, kind, !valid[ENCLOSING_TREE_START]);
    return emit(lexer, valid, kind);
  }
  if (lexer->lookahead == '>' || lexer->lookahead == '=')
    return angle_punctuation(state, lexer, valid);
  if ((valid[GENERIC_ARGS_START] || valid[LESS_THAN]) && take(lexer, '<')) {
    lexer->mark_end(lexer);
    bool shift = take(lexer, '<');
    if (lexer->lookahead == '=') return false;
    if (valid[GENERIC_ARGS_START] && !recovering) {
      lexer->result_symbol = GENERIC_ARGS_START;
      return true;
    }
    if (!valid[LESS_THAN] || shift || lexer->lookahead == '-') return false;
    lexer->result_symbol = LESS_THAN;
    return true;
  }
  if (
    !recovering &&
    (valid[RBRACE] || valid[MACRO_ITEM_CLOSE]) &&
    take(lexer, '}')
  ) {
    lexer->mark_end(lexer);
    bool trivia = skip_trivia(lexer);
    bool before_else = trivia && lexer->lookahead == 'e';
    bool item = valid[MACRO_ITEM_CLOSE];
    if (
      item &&
      valid[RBRACE] &&
      trivia &&
      (lexer->lookahead == '}' ||
        lexer->lookahead == '?' ||
        (take(lexer, '.') && lexer->lookahead != '.'))
    )
      item = false;
    if (state) state->brace_before_else = before_else && else_word(lexer);
    return emit_marked(lexer, valid, item ? MACRO_ITEM_CLOSE : RBRACE);
  }
  if (
    valid[LET_ELSE] &&
    (!state || !state->brace_before_else) &&
    lexer->lookahead == 'e'
  ) {
    if (!else_word(lexer)) return false;
    lexer->mark_end(lexer);
    kind = LET_ELSE;
  } else if (valid[RANGE_DOTS] && take(lexer, '.')) {
    if (!take(lexer, '.') || lexer->lookahead == '.' || lexer->lookahead == '=')
      return false;
    lexer->mark_end(lexer);
    kind = RANGE_DOTS;
  } else if (valid[COLON] && take(lexer, ':')) {
    if (lexer->lookahead == ':') return false;
    lexer->mark_end(lexer);
    kind = COLON;
  } else if (valid[BANG] && !recovering && take(lexer, '!')) {
    if (lexer->lookahead == '=') return false;
    lexer->mark_end(lexer);
    kind = BANG;
  } else if (take(lexer, '/')) {
    kind = after_slash(lexer, true);
    if (kind != LINE_COMMENT) lexer->mark_end(lexer);
  } else if (take(lexer, '#')) {
    if (lexer->lookahead == '#' || lexer->lookahead == '"') return false;
    lexer->mark_end(lexer);
    kind = POUND;
  } else if (lexer->lookahead >= '0' && lexer->lookahead <= '9') {
    if (valid[TUPLE_INDEX] && !valid[INTEGER_DIGITS]) {
      if (!take(lexer, '0'))
        while (digit_value(lexer->lookahead) < 10) advance(lexer);
      kind = xid_kind(lexer->lookahead) ? -1 : TUPLE_INDEX;
    } else
      kind = number(lexer, valid[NUMERIC_FIELD_NAME] && !valid[INTEGER_DIGITS]);
  } else if (take(lexer, '\'')) {
    lexer->mark_end(lexer);
    kind = after_apostrophe(lexer);
    if (kind < 0 && recovering) kind = CHAR_QUOTE;
    else if (kind != CHAR_START) lexer->mark_end(lexer);
    if (
      kind == LIFETIME_TOKEN &&
      valid[BREAK_LABEL_BEFORE_BODY] &&
      !recovering &&
      before_block(lexer)
    )
      kind = BREAK_LABEL_BEFORE_BODY;
  } else if (take(lexer, '"')) {
    if (!valid[STRING_START] && !valid[MACRO_STRING_START]) return false;
    lexer->mark_end(lexer);
    kind = string_start(lexer, STRING_START);
  } else if (take(lexer, 'r')) kind = raw_prefix(lexer, RAW_STRING_START, true);
  else if (take(lexer, 'b')) {
    kind =
      byte_literal_or_break(lexer, valid[BREAK_BEFORE_BODY] && !recovering);
  } else if (take(lexer, 'c')) {
    lexer->mark_end(lexer);
    if (take(lexer, 'r')) kind = raw_prefix(lexer, RAW_C_STRING_START, true);
    else if (take(lexer, '"')) kind = string_start(lexer, C_STRING_START);
    else return false;
  } else return false;
  if (!emit(lexer, valid, kind)) return false;
  include_lookahead(lexer, kind == NUMERIC_FIELD_NAME || kind == TUPLE_INDEX);
  if (!state) return true;
  if (
    kind == STRING_START ||
    kind == BYTE_STRING_START ||
    kind == C_STRING_START ||
    kind == MACRO_STRING_START ||
    kind == MACRO_BYTE_STRING_START ||
    kind == MACRO_C_STRING_START
  )
    state->in_string = true;
  if (kind == CHAR_START || kind == BYTE_START) state->in_char = true;
  if (kind != LINE_COMMENT && kind != BLOCK_COMMENT)
    state->brace_before_else = false;
  return true;
}
