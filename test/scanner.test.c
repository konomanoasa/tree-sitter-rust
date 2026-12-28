#include "../src/tree_sitter/parser.h"
#include <assert.h>
#include <string.h>

#ifdef TREE_SITTER_REUSE_ALLOCATOR
#include <stdlib.h>
void *(*ts_current_malloc)(size_t) = malloc;
void *(*ts_current_calloc)(size_t, size_t) = calloc;
void (*ts_current_free)(void *) = free;
#endif

typedef struct {
  TSLexer lexer;
  const char *text;
  size_t length;
  size_t position;
  size_t marked;
} Input;

#include "../src/scanner.c"

static void mock_advance(TSLexer *lexer, bool skip) {
  (void)skip;
  Input *input = (Input *)lexer;
  if (input->position < input->length) ++input->position;
  lexer->lookahead = (unsigned char)input->text[input->position];
}

static void mock_mark_end(TSLexer *lexer) {
  Input *input = (Input *)lexer;
  input->marked = input->position;
}

static bool mock_eof(const TSLexer *lexer) {
  const Input *input = (const Input *)lexer;
  return input->position == input->length;
}

static Input input_for(const char *text) {
  return (
    Input
  ){.lexer =
      {.lookahead = (unsigned char)text[0],
        .advance = mock_advance,
        .mark_end = mock_mark_end,
        .eof = mock_eof},
    .text = text,
    .length = strlen(text)};
}

static void pair_start_ends_after_the_first_adjacent_symbol(void) {
  static const struct {
    const char *adjacent, *separated, *single;
    int kind;
  } cases[] = {
    {"&&x", "&/*gap*/&x", "&", DOUBLE_BORROW_START},
    {"||x", "|/*gap*/|x", "|", EMPTY_CLOSURE_START},
  };
  for (size_t i = 0; i < sizeof(cases) / sizeof(*cases); ++i) {
    bool valid[TOKEN_COUNT] = {
      [DOUBLE_BORROW_START] = true,
      [EMPTY_CLOSURE_START] = true
    };
    Input input = input_for(cases[i].adjacent);
    assert(tree_sitter_rust_external_scanner_scan(NULL, &input.lexer, valid));
    assert(input.lexer.result_symbol == cases[i].kind && input.marked == 1);
    input = input_for(cases[i].separated);
    assert(!tree_sitter_rust_external_scanner_scan(NULL, &input.lexer, valid));
    input = input_for(cases[i].single);
    assert(!tree_sitter_rust_external_scanner_scan(NULL, &input.lexer, valid));
  }
}

static void macro_end_looks_past_comments_without_consuming_them(void) {
  static const struct {
    const char *follower;
    int kind;
  } cases[] = {
    {" /* nested /* c */ */ ?", MACRO_VALUE_END},
    {" // c\n.f()", MACRO_VALUE_END},
    {" /* c */ ..", MACRO_ITEM_END},
    {" else", MACRO_ITEM_END},
    {" /* c */", MACRO_ITEM_END},
  };
  bool valid[TOKEN_COUNT] = {[MACRO_VALUE_END] = true, [MACRO_ITEM_END] = true};
  for (size_t i = 0; i < sizeof(cases) / sizeof(*cases); ++i) {
    Input input = input_for(cases[i].follower);
    assert(tree_sitter_rust_external_scanner_scan(NULL, &input.lexer, valid));
    assert(input.lexer.result_symbol == cases[i].kind && input.marked == 0);
  }
}

static void
recovery_distinguishes_a_saved_literal_closer_from_a_new_opener(void) {
  static const struct {
    TSSymbol start;
    TSSymbol close;
    const char *literal;
    const char *closer;
    const char *opener;
  } cases[] = {
    {STRING_START, STRING_CLOSE_QUOTE, "\"a\"", "\"; fn after(){}", "\"b\""},
    {CHAR_START, CHAR_QUOTE, "'a'", "','b'", "'b'"},
  };
  for (size_t i = 0; i < sizeof(cases) / sizeof(*cases); ++i) {
    void *state = tree_sitter_rust_external_scanner_create();
    bool open[TOKEN_COUNT] = {false};
    open[cases[i].start] = true;
    Input input = input_for(cases[i].literal);
    assert(tree_sitter_rust_external_scanner_scan(state, &input.lexer, open));
    assert(input.lexer.result_symbol == cases[i].start && input.marked == 1);

    char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
    unsigned length =
      tree_sitter_rust_external_scanner_serialize(state, buffer);
    assert(length == 1);
    tree_sitter_rust_external_scanner_destroy(state);
    state = tree_sitter_rust_external_scanner_create();
    tree_sitter_rust_external_scanner_deserialize(state, buffer, length);

    bool recovery[TOKEN_COUNT];
    for (unsigned j = 0; j < TOKEN_COUNT; ++j) recovery[j] = true;
    input = input_for(cases[i].closer);
    assert(
      tree_sitter_rust_external_scanner_scan(state, &input.lexer, recovery)
    );
    assert(input.lexer.result_symbol == cases[i].close && input.position == 1);
    assert(tree_sitter_rust_external_scanner_serialize(state, buffer) == 0);
    input = input_for(cases[i].opener);
    assert(
      tree_sitter_rust_external_scanner_scan(state, &input.lexer, recovery)
    );
    assert(input.lexer.result_symbol == cases[i].start && input.marked == 1);
    tree_sitter_rust_external_scanner_destroy(state);
  }
}

static void raw_string_allows_255_hashes_and_rejects_256(void) {
  char text[520];
  for (size_t hashes = 255; hashes <= 256; ++hashes) {
    size_t offset = 0;
    text[offset++] = 'r';
    memset(text + offset, '#', hashes);
    offset += hashes;
    text[offset++] = '"';
    text[offset++] = 'x';
    text[offset++] = '"';
    memset(text + offset, '#', hashes);
    offset += hashes;
    text[offset] = 0;
    Input input = input_for(text);
    bool valid[TOKEN_COUNT] = {[RAW_STRING_START] = true};
    bool accepted =
      tree_sitter_rust_external_scanner_scan(NULL, &input.lexer, valid);
    assert(accepted == (hashes == 255));
    if (!accepted) continue;
    assert(input.lexer.result_symbol == RAW_STRING_START && input.marked == 1);
    void *state = tree_sitter_rust_external_scanner_create();
    input = input_for(text + input.marked);
    bool open[TOKEN_COUNT] = {
      [RAW_OPEN_QUOTE] = true,
      [RAW_OPEN_HASHES] = true
    };
    assert(tree_sitter_rust_external_scanner_scan(state, &input.lexer, open));
    assert(
      input.lexer.result_symbol == RAW_OPEN_HASHES &&
      input.position == hashes &&
      input.lexer.lookahead == '"'
    );
    const char *body = input.text + input.position + 1;
    char buffer[TREE_SITTER_SERIALIZATION_BUFFER_SIZE];
    unsigned length =
      tree_sitter_rust_external_scanner_serialize(state, buffer);
    tree_sitter_rust_external_scanner_destroy(state);
    state = tree_sitter_rust_external_scanner_create();
    tree_sitter_rust_external_scanner_deserialize(state, buffer, length);
    input = input_for(body);
    bool inside[TOKEN_COUNT] = {
      [RAW_STRING_CONTENT] = true,
      [RAW_CLOSE_QUOTE] = true
    };
    assert(tree_sitter_rust_external_scanner_scan(state, &input.lexer, inside));
    assert(
      input.lexer.result_symbol == RAW_STRING_CONTENT && input.marked == 1
    );
    input = input_for(body + input.marked);
    assert(tree_sitter_rust_external_scanner_scan(state, &input.lexer, inside));
    assert(input.lexer.result_symbol == RAW_CLOSE_QUOTE && input.marked == 1);
    input = input_for(input.text + input.marked);
    bool close[TOKEN_COUNT] = {[RAW_CLOSE_HASHES] = true};
    assert(tree_sitter_rust_external_scanner_scan(state, &input.lexer, close));
    assert(
      input.lexer.result_symbol == RAW_CLOSE_HASHES && mock_eof(&input.lexer)
    );
    assert(tree_sitter_rust_external_scanner_serialize(state, buffer) == 0);
    tree_sitter_rust_external_scanner_destroy(state);
  }
}

static void source_start_returns_only_an_enabled_marker(void) {
  bool valid[TOKEN_COUNT] = {[FILE_START] = true};
  Input input = input_for("#!tool");
  assert(!tree_sitter_rust_external_scanner_scan(NULL, &input.lexer, valid));
  valid[FILE_START] = false;
  valid[SHEBANG_START] = true;
  input = input_for("#!tool");
  assert(tree_sitter_rust_external_scanner_scan(NULL, &input.lexer, valid));
  assert(input.lexer.result_symbol == SHEBANG_START && input.marked == 0);
  input = input_for("#![attr]");
  assert(!tree_sitter_rust_external_scanner_scan(NULL, &input.lexer, valid));
}

static void repetition_open_keeps_lookahead_within_its_group(void) {
  static const struct {
    const char *source;
    bool accepted;
  } cases[] = {
    {"($name: $ty),*", true},
    {"([x] {y} /* ) */ \"]\")*", true},
    {"($x:ident) /* gap */ => +", true},
    {"($x:ident,*) /* gap */ => /* body */ {", false},
    {"($($x),*;* }", false},
    {"($name: $ty,* } fn after(){}", false},
    {"($name: $ty", false},
  };
  bool valid[TOKEN_COUNT] = {[REPETITION_OPEN] = true};
  for (size_t i = 0; i < sizeof(cases) / sizeof(*cases); ++i) {
    Input input = input_for(cases[i].source);
    assert(
      tree_sitter_rust_external_scanner_scan(NULL, &input.lexer, valid) ==
      cases[i].accepted
    );
    if (cases[i].accepted)
      assert(input.lexer.result_symbol == REPETITION_OPEN && input.marked == 1);
  }
  Input nested = input_for("($($ /* gap */ ($x)*)+)*");
  assert(tree_sitter_rust_external_scanner_scan(NULL, &nested.lexer, valid));
  assert(nested.marked == 1 && nested.position == strlen("($($ /* gap */ "));
}

static void lookahead_stops_at_the_first_leaf(void) {
  static const struct {
    const char *source;
    int kind;
    size_t end;
  } cases[] = {
    {"fn /* gap */ (u8)", BARE_FN, 2},
    {"<fnName>", GENERIC_ARGS_START, 0},
    {"-> fn /* gap */ ()", TYPE_ARROW, 2},
    {"(T, U)", TYPE_OPEN, 1},
    {"123_4e1", FLOAT_DIGITS, 3},
    {"1_23u8", INTEGER_DIGITS, 1},
    {"//// plain", LINE_COMMENT, 2},
    {"/// doc", OUTER_LINE_DOC, 3},
    {"/**/", BLOCK_COMMENT, 2},
    {"/** doc */", OUTER_BLOCK_DOC, 3},
    {"a/*b*/", BLOCK_TEXT, 1},
    {"x\r\n", LINE_TEXT, 1},
  };
  for (size_t i = 0; i < sizeof(cases) / sizeof(*cases); ++i) {
    Input input = input_for(cases[i].source);
    bool valid[TOKEN_COUNT] = {false};
    valid[cases[i].kind] = true;
    if (cases[i].kind == FLOAT_DIGITS) valid[INTEGER_DIGITS] = true;
    if (cases[i].kind == BLOCK_TEXT) valid[BLOCK_END] = true;
    if (cases[i].kind == LINE_TEXT) valid[LINE_END] = true;
    assert(tree_sitter_rust_external_scanner_scan(NULL, &input.lexer, valid));
    assert(input.lexer.result_symbol == cases[i].kind);
    assert(input.marked == cases[i].end);
  }
}

static void word_left_to_the_lexer_reads_only_a_non_ascii_follower(void) {
  static const struct {
    const char *source;
    size_t end;
  } cases[] = {
    {"in\x85x", 3},
    {"in x", 2},
  };
  bool valid[TOKEN_COUNT] = {[SPLIT_WORD] = true};
  for (size_t i = 0; i < sizeof(cases) / sizeof(*cases); ++i) {
    Input input = input_for(cases[i].source);
    assert(!tree_sitter_rust_external_scanner_scan(NULL, &input.lexer, valid));
    assert(input.position == cases[i].end);
  }
}

int main(void) {
  lookahead_stops_at_the_first_leaf();
  word_left_to_the_lexer_reads_only_a_non_ascii_follower();
  repetition_open_keeps_lookahead_within_its_group();
  source_start_returns_only_an_enabled_marker();
  pair_start_ends_after_the_first_adjacent_symbol();
  macro_end_looks_past_comments_without_consuming_them();
  recovery_distinguishes_a_saved_literal_closer_from_a_new_opener();
  raw_string_allows_255_hashes_and_rejects_256();
  return 0;
}
