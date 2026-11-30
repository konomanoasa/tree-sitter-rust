import tokens from "./src/tokens.json" with { type: "json" };
import { identifierContinue, identifierStart } from "./unicode/identifiers.js";
import { characterClass } from "./unicode/ranges.js";

const keyword = ($, ...words) =>
  seq(words.length === 1 ? words[0] : choice(...words), $._word_end);
const commaList1 = (rule) => seq(rule, repeat(seq(",", rule)), optional(","));
const commaList = (rule) => optional(commaList1(rule));
const leadingCommaList = (first, later) =>
  seq(repeat(seq(first, ",")), choice(first, later));

const pathName = ($) =>
  choice($._identifier, keyword($, "self", "Self", "super", "crate"));
const structFieldName = ($) =>
  choice($._identifier, alias($._numeric_field_name, $.tuple_index));
const itemSafety = ($) => keyword($, "safe", "unsafe");

const weakIdentifiers = ($) =>
  ["macro_rules", "raw", "safe", "union"].map((word) =>
    alias(word, $.identifier),
  );

const declaration = ($, parameters) =>
  seq(
    keyword($, "fn"),
    field("name", $._function_name),
    optional($.generic_params),
    parameters,
    optional(seq("->", field("return_type", $._type))),
    optional($.where_clause),
  );

const signature = ($, parameters) =>
  seq(
    optional(keyword($, "const")),
    optional(keyword($, "async")),
    optional(itemSafety($)),
    optional($._extern_qualifier),
    declaration($, parameters),
  );

function parameters(ordinary, variadic, receiver) {
  const tail = seq(
    repeat(seq(ordinary, ",")),
    optional(choice(ordinary, seq(variadic, optional(",")))),
  );
  return seq(
    "(",
    receiver ? choice(receiver, seq(optional(seq(receiver, ",")), tail)) : tail,
    ")",
  );
}

const parameter = ($, pattern, type) =>
  seq(repeat($.outer_attribute), field("pattern", pattern), ":", type);
const typed = ($, pattern) => parameter($, pattern, field("type", $._type));

const fragments = [
  "block",
  "expr",
  "expr_2021",
  "ident",
  "item",
  "lifetime",
  "literal",
  "meta",
  "pat",
  "pat_param",
  "path",
  "stmt",
  "tt",
  "ty",
  "vis",
];
const delimited = ($, body) =>
  choice(
    seq("(", body, ")"),
    seq("[", body, "]"),
    seq("{", body, $._close_brace),
  );
const repetitionEnd = ($) =>
  choice(
    field("operator", "?"),
    seq(
      optional(field("separator", $._macro_separator)),
      field("operator", choice("*", "+")),
    ),
  );
const treeContents = ($, parent = "", insideEnclosingTree = false) => {
  const child = alias($._nested_tree, $.delim_token_tree);
  const atom = choice($._matcher_token, "$");
  if (!parent) return repeat(choice(child, atom));
  const enclosing = alias($[`_enclosing_${parent}_tree`], $.delim_token_tree);
  return repeat(
    choice(
      seq($[`_nested_in_${parent}`], child),
      insideEnclosingTree ? enclosing : seq($._enclosing_tree_start, enclosing),
      atom,
    ),
  );
};
const transcriberTokens = ($) =>
  seq(repeat($._transcriber_token), optional("$"));

const pathSegment = ($, name) =>
  seq(name, optional(seq("::", choice($.generic_args, $.type_path_fn))));
const elementValue = ($) =>
  choice($._expression, $._inner_attributed_expression);
const innerBlock = ($) => alias($.block_with_inner, $.block_expression);
const bodyBlock = ($) => choice($.block_expression, innerBlock($));
const asyncBlock = ($, body) =>
  seq(keyword($, "async"), optional(keyword($, "move")), body);
const matchExpression = ($, ...attributes) =>
  seq(
    keyword($, "match"),
    field("value", $._condition_expression),
    "{",
    ...attributes,
    repeat($.match_arm),
    optional(alias($.last_match_arm, $.match_arm)),
    $._close_brace,
  );

const letChain = (operand, binding) =>
  seq(
    repeat(seq(operand, "&&")),
    binding,
    repeat(seq("&&", choice(binding, operand))),
  );
const letCondition = ($, value) =>
  seq(
    repeat($.outer_attribute),
    keyword($, "let"),
    field("pattern", $.pattern),
    "=",
    field("value", value),
  );

const constantDeclaration = ($, name) =>
  seq(keyword($, "const"), field("name", name), ":", field("type", $._type));
const constantDefinition = ($, head) =>
  seq(head, "=", field("value", $._expression), ";");

const implBody = ($, item) =>
  seq(
    optional($.where_clause),
    "{",
    repeat($.inner_attribute),
    repeat(alias(item, $.associated_item)),
    $._close_brace,
  );

const associatedItem = ($, member) =>
  seq(
    repeat($.outer_attribute),
    choice($.macro_invocation_semi, seq(optional($.visibility), member)),
  );

const closure = ($, body) =>
  prec.right(
    seq(
      optional(keyword($, "async")),
      optional(keyword($, "move")),
      choice("||", seq("|", commaList($.closure_param), "|")),
      choice(
        field("body", body),
        seq(
          "->",
          field("return_type", $._type_no_bounds),
          field("body", $.block_expression),
        ),
      ),
    ),
  );

function operators(context) {
  const restricted = context === "condition";
  const statement = context === "statement";
  const prefix = `_${context}_`;
  const rules = {};
  const postfix = ($) => $[`${prefix}postfix`];
  const strong = ($) => $[`${prefix}strong`];
  const comparable = ($) => $[`${prefix}comparable`];
  const boolean = ($) => $[`${prefix}boolean`];
  const ranged = ($) => $[`${prefix}ranged`];
  const expr = ($) => (restricted ? $._condition_expression : $._expression);
  const rangeTail = ($) =>
    restricted ? $._condition_range_tail : $._range_tail;
  const prefixRange = ($) =>
    restricted ? $._condition_prefix_range : $._prefix_range;
  const rightStrong = ($) =>
    choice(restricted ? $._condition_strong : $._value_strong, prefixRange($));
  const rightBoolean = ($) =>
    choice(
      restricted ? $._condition_boolean : $._value_boolean,
      prefixRange($),
    );
  const receiver = ($) => choice(postfix($), $._expression_with_block);
  const callable = statement ? postfix : receiver;
  function form(name, body) {
    const key = prefix + name;
    rules[key] = body;
    return ($) => alias($[key], $[name]);
  }
  const unary = (name, body) =>
    statement ? ($) => alias($[`_value_${name}`], $[name]) : form(name, body);
  const value = ($) => field("value", rightStrong($));
  const binary = ($, left, op, right = rightStrong) =>
    seq(
      field("left", left($)),
      field("operator", op),
      field("right", right($)),
    );
  const postfixForms = [
    form("try_propagation_expression", ($) =>
      prec.left(15, seq(field("value", receiver($)), "?")),
    ),
    form("call_expression", ($) =>
      prec.left(15, seq(field("function", callable($)), $.call_arguments)),
    ),
    form("method_call_expression", ($) =>
      prec.dynamic(
        1,
        prec.left(
          16,
          seq(
            field("receiver", receiver($)),
            ".",
            field("method", alias($._method_segment, $.path_expr_segment)),
            $.call_arguments,
          ),
        ),
      ),
    ),
    form("field_expression", ($) =>
      prec.left(
        15,
        seq(field("value", receiver($)), ".", field("name", $._identifier)),
      ),
    ),
    form("tuple_indexing_expression", ($) =>
      prec.left(
        15,
        seq(field("value", receiver($)), ".", field("index", $.tuple_index)),
      ),
    ),
    form("index_expression", ($) =>
      prec.left(
        15,
        seq(
          field("value", callable($)),
          "[",
          field("index", $._expression),
          "]",
        ),
      ),
    ),
    form("await_expression", ($) =>
      prec.left(15, seq(field("value", receiver($)), ".", keyword($, "await"))),
    ),
  ];
  const unaryForms = [
    unary("borrow_expression", ($) =>
      prec.right(
        13,
        seq(
          choice("&", "&&"),
          optional(
            choice(
              keyword($, "mut"),
              seq(keyword($, "raw"), keyword($, "const", "mut")),
            ),
          ),
          value($),
        ),
      ),
    ),
    unary("dereference_expression", ($) => prec.right(13, seq("*", value($)))),
    unary("negation_expression", ($) =>
      prec.right(13, seq(field("operator", choice("-", "!")), value($))),
    ),
  ];
  const strongForms = [
    ...unaryForms,
    form("type_cast_expression", ($) =>
      prec.left(
        12,
        seq(
          field("value", strong($)),
          keyword($, "as"),
          field("type", $._type_no_bounds),
        ),
      ),
    ),
    form("arithmetic_or_logical_expression", ($) =>
      choice(
        prec.left(
          11,
          binary($, strong, choice("*", "%", alias($._slash, "/"))),
        ),
        prec.left(10, binary($, strong, choice("+", "-"))),
        prec.left(9, binary($, strong, choice("<<", ">>"))),
        prec.left(8, binary($, strong, "&")),
        prec.left(7, binary($, strong, "^")),
        prec.left(6, binary($, strong, "|")),
      ),
    ),
  ];
  const primary = ($) =>
    restricted
      ? [
          $._primary,
          alias($._condition_break, $.break_expression),
          alias($._condition_closure, $.closure_expression),
        ]
      : [$._primary, $.closure_expression, $.struct_expression];
  rules[`${prefix}postfix`] = ($) =>
    choice(...postfixForms.map((f) => f($)), ...primary($));
  rules[`${prefix}strong`] = ($) =>
    choice(...strongForms.map((f) => f($)), callable($));
  if (!restricted) {
    rules[`${prefix}attributable`] = ($) =>
      choice(...unaryForms.map((f) => f($)), postfix($));
  }
  const compare = form("comparison_expression", ($) =>
    prec(
      5,
      binary(
        $,
        strong,
        choice("==", "!=", alias($._less_than, "<"), ">", "<=", ">="),
      ),
    ),
  );
  rules[`${prefix}comparable`] = ($) => choice(strong($), compare($));
  const logic = form("lazy_boolean_expression", ($) =>
    choice(
      prec.left(4, binary($, boolean, "&&", rightBoolean)),
      prec.left(3, binary($, boolean, "||", rightBoolean)),
    ),
  );
  rules[`${prefix}boolean`] = ($) => choice(comparable($), logic($));
  const range = form("range_expression", ($) =>
    prec.right(2, seq(field("start", boolean($)), rangeTail($))),
  );
  rules[`${prefix}ranged`] = ($) =>
    choice(boolean($), prefixRange($), range($));
  const assign = form("assignment_expression", ($) =>
    prec.right(1, binary($, ranged, "=", expr)),
  );
  const compound = form("compound_assignment_expression", ($) =>
    prec.right(
      1,
      binary(
        $,
        ranged,
        choice("+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>="),
        expr,
      ),
    ),
  );
  rules[context === "value" ? "_expression" : `${prefix}expression`] = ($) =>
    choice(ranged($), assign($), compound($));
  if (context === "value") {
    rules._let_else_value = ($) =>
      choice(comparable($), prefixRange($), range($), assign($), compound($));
  }
  return rules;
}

const alternatives = (element) =>
  seq(optional("|"), element, repeat(seq("|", element)));
const elements = (pattern, rest) =>
  seq(
    repeat(seq(pattern, ",")),
    optional(
      choice(pattern, seq(rest, optional(seq(",", commaList(pattern))))),
    ),
  );
const binding = ($, target) =>
  prec.dynamic(
    2,
    seq(
      optional(keyword($, "ref")),
      optional(keyword($, "mut")),
      field("name", $._identifier),
      target,
    ),
  );
const subpattern = (pattern) => seq("@", field("pattern", pattern));
const ranges = ($) =>
  choice(
    $.range_pattern,
    alias($._open_range_pattern, $.range_pattern),
    alias($._obsolete_range_pattern, $.range_pattern),
  );

const wordPattern = new RegExp(
  `${characterClass(identifierStart)}${characterClass(identifierContinue)}*`,
  "u",
);

const literals = [
  "integer_literal",
  "float_literal",
  "char_literal",
  "byte_literal",
  "string_literal",
  "byte_string_literal",
  "c_string_literal",
  "raw_string_literal",
  "raw_byte_string_literal",
  "raw_c_string_literal",
];

function literalRules(stem, body, ending) {
  const name = `${stem}_literal`;
  return {
    [name]: ($) => {
      const literal = body($, "");
      return ending ? seq(literal, ending($)) : literal;
    },
    [`_macro_${name}`]: ($) => seq(body($, "macro_"), $.literal_suffix),
  };
}

const numberEnding = ($) => choice($._literal_end, $.literal_suffix);

function integerBody($, variant) {
  const based = (prefix, digits) =>
    seq(
      alias($[`_${variant}${prefix}_prefix`], $.literal_prefix),
      alias(token.immediate(digits), $.number_digits),
    );
  return choice(
    alias($[`_${variant}integer_digits`], $.number_digits),
    based("binary", /_*[01][01_]*/),
    based("octal", /_*[0-7][0-7_]*/),
    based("hex", /_*[0-9a-fA-F][0-9a-fA-F_]*/),
  );
}

function floatBody($, variant) {
  return seq(
    alias($[`_${variant}float_digits`], $.number_digits),
    choice(
      seq(
        $.decimal_point,
        optional(
          seq(alias($._decimal_digits, $.number_digits), optional($._exponent)),
        ),
      ),
      $._exponent,
    ),
  );
}

function literalEscape($, stem) {
  const mode = stem.startsWith("byte")
    ? "byte"
    : stem === "c_string"
      ? "c_string"
      : "text";
  return choice(
    alias($[`_${stem}_escape`], $.escape_sequence),
    alias($[`${mode}_numeric_escape`], $.escape_sequence),
  );
}

function numericEscape($, mode) {
  const hex = alias($._hex_escape_digits, $.escape_digits);
  const unicode = seq(
    alias($._escape_open_brace, "{"),
    alias($._unicode_escape_digits, $.escape_digits),
    alias($._escape_close_brace, "}"),
  );
  return seq(
    field("prefix", alias($[`_${mode}_escape_prefix`], $.escape_prefix)),
    mode === "byte" ? hex : choice(hex, unicode),
  );
}

function characterRules(stem) {
  return literalRules(stem, ($) => {
    const quote = alias($._char_quote, "'");
    const opening =
      stem === "byte"
        ? seq(alias($._byte_start, $.literal_prefix), quote)
        : alias($._char_start, "'");
    return seq(
      opening,
      choice(
        alias($[`_${stem}_content`], $.character_content),
        literalEscape($, stem),
      ),
      quote,
    );
  });
}

function stringRules(stem) {
  return literalRules(stem, ($, variant) => {
    const start = $[`_${variant}${stem}_start`];
    const prefix = alias(start, $.literal_prefix);
    const content = alias($[`_${stem}_content`], $.string_content);
    const quote = token.immediate('"');
    if (stem.startsWith("raw_")) {
      const body = seq(optional(content), alias($._raw_close_quote, '"'));
      return seq(
        prefix,
        choice(
          seq(alias($._raw_open_quote, '"'), body),
          seq(
            alias($._raw_open_hashes, $.raw_string_hashes),
            quote,
            body,
            alias($._raw_close_hashes, $.raw_string_hashes),
          ),
        ),
      );
    }
    return seq(
      stem === "string" ? alias(start, '"') : seq(prefix, quote),
      repeat(choice(content, literalEscape($, stem))),
      choice(quote, alias($._string_close_quote, '"')),
    );
  });
}

const punctuation = [
  "...",
  "..=",
  "<<=",
  ">>=",
  "!=",
  "%=",
  "&&",
  "&=",
  "*=",
  "+=",
  "-=",
  "->",
  "..",
  "/=",
  "::",
  "<-",
  "<<",
  "<=",
  "==",
  "=>",
  ">=",
  ">>",
  "^=",
  "|=",
  "||",
  "!",
  "$",
  "%",
  "&",
  "*",
  "+",
  ",",
  "-",
  ".",
  ":",
  ";",
  "<",
  "=",
  ">",
  "?",
  "@",
  "^",
  "|",
  "~",
];

export default grammar({
  name: "rust",
  word: ($) => $._word,
  conflicts: ($) => [
    [$._close_brace, $._brace_macro_item_tree],
    [$._declaration_pattern, $._non_binding_pattern],
    [$._path_name, $.slice_binding],
    [$.mut_parameter_name, $.identifier_pattern],
    [$.parameter_name, $.identifier_pattern],
    [$._method_parameters, $._trait_declaration_parameters],
    [$.path_expr_segment, $._single_parameter_segment],
    [$._identifier, $.macro_rules_definition],
    [$._condition_range_tail],
    [$._range_tail],
    [$._value_boolean, $._match_guard_operand],
    [$.type_param, $._path_name],
    [$.bare_function_type],
    [$.identifier_pattern],
    [$.qualified_type_path],
    [$.type_path],
    [$._type_no_bounds, $._bare_one_bound],
    [$._trait_bound],
    [$._trait_bound, $._bare_one_bound],
    [$._bound, $._impl_one_bound],
    [$._bound, $._dyn_one_bound],
    [$.visibility],
    [$.macro_invocation_semi, $.delim_token_tree],
    [$._trait_bound, $._type_no_bounds],
    [$._condition_boolean, $._chain_operand],
    [$._path_name, $.identifier_pattern],
    [$._type_path_segment],
    [$.path_expr_segment],
    [$._simple_path_segment, $._path_name],
    [$.simple_path],
  ],
  reserved: { global: () => tokens.keywords },
  externals: ($) => tokens.externals.map(({ name }) => $[name]),
  extras: ($) => [/\p{Pattern_White_Space}/u, $.line_comment, $.block_comment],

  rules: {
    crate: ($) =>
      seq(
        choice($._file_start, $.shebang),
        repeat($.inner_attribute),
        repeat($.item),
      ),
    shebang: ($) => seq($._shebang_start, $._shebang_line),
    item: ($) =>
      seq(
        repeat($.outer_attribute),
        choice(
          $.macro_invocation_semi,
          $.macro_rules_definition,
          seq(optional($.visibility), $._declaration),
        ),
      ),
    inner_attribute: ($) =>
      choice(
        $.inner_line_doc,
        $.inner_block_doc,
        seq(alias($._pound, "#"), "!", "[", $.attr, "]"),
      ),
    outer_attribute: ($) =>
      choice(
        $.outer_line_doc,
        $.outer_block_doc,
        seq(alias($._pound, "#"), "[", $.attr, "]"),
      ),
    attr: ($) =>
      choice($._attr_body, seq(keyword($, "unsafe"), "(", $._attr_body, ")")),
    _attr_body: ($) =>
      seq(
        field("path", $.simple_path),
        optional(
          choice(
            field("input", $.delim_token_tree),
            seq("=", field("input", $._expression)),
          ),
        ),
      ),

    macro_invocation_semi: ($) =>
      seq(
        field("path", $.simple_path),
        "!",
        choice(
          seq(
            field("tree", alias($._paren_or_bracket_tree, $.delim_token_tree)),
            ";",
          ),
          field("tree", alias($._brace_macro_item_tree, $.delim_token_tree)),
        ),
      ),

    simple_path: ($) =>
      seq(
        optional("::"),
        $._simple_path_segment,
        repeat(seq("::", $._simple_path_segment)),
      ),
    _simple_path_segment: ($) =>
      choice($._identifier, keyword($, "crate", "self", "super")),

    delim_token_tree: ($) => choice($._paren_or_bracket_tree, $._brace_tree),
    _paren_or_bracket_tree: ($) =>
      choice(
        seq("(", treeContents($, "paren"), ")"),
        seq("[", treeContents($, "bracket"), "]"),
      ),
    _enclosing_paren_tree: ($) => seq("(", treeContents($, "paren", true), ")"),
    _enclosing_bracket_tree: ($) =>
      seq("[", treeContents($, "bracket", true), "]"),
    _enclosing_brace_tree: ($) =>
      seq("{", treeContents($, "brace", true), $._close_brace),
    _nested_tree: ($) => {
      const contents = treeContents($);
      return choice(
        seq("(", contents, ")"),
        seq("[", contents, "]"),
        seq("{", contents, $._close_brace),
      );
    },
    _close_brace: ($) => choice("}", alias($._rbrace, "}")),
    _brace_tree: ($) => seq("{", treeContents($, "brace"), $._close_brace),
    _brace_macro_item_tree: ($) =>
      seq(
        "{",
        treeContents($, "brace"),
        choice("}", alias($._macro_item_close, "}")),
      ),

    _macro_name: ($) => choice($._identifier, keyword($, ...tokens.keywords)),
    _macro_binding_name: ($) =>
      choice(
        $._identifier,
        keyword($, ...tokens.keywords.filter((k) => k !== "crate")),
      ),
    _macro_atom: ($) =>
      choice(
        $._macro_name,
        $._lifetime,
        alias($._keyword_lifetime, $.lifetime_token),
        $._literal,
        ...literals.map((name) => alias($[`_macro_${name}`], $[name])),
        alias($._slash, "/"),
        alias($._pound, "#"),
        $.inner_line_doc,
        $.outer_line_doc,
        $.inner_block_doc,
        $.outer_block_doc,
      ),
    _matcher_token: ($) =>
      choice($._macro_atom, ...punctuation.filter((token) => token !== "$")),
    _macro_separator: ($) =>
      choice(
        $._macro_atom,
        ...punctuation.filter((token) => !["*", "+", "?"].includes(token)),
      ),
    _lifetime: ($) =>
      choice($.lifetime_token, alias($._special_lifetime, $.lifetime_token)),
    ...literalRules("integer", integerBody, numberEnding),
    ...literalRules("float", floatBody, numberEnding),
    decimal_point: () => token.immediate("."),
    _exponent: ($) =>
      seq(
        $.exponent_marker,
        optional($.exponent_sign),
        alias($._decimal_digits, $.number_digits),
      ),
    exponent_sign: () => token.immediate(choice("+", "-")),
    text_numeric_escape: ($) => numericEscape($, "text"),
    byte_numeric_escape: ($) => numericEscape($, "byte"),
    c_string_numeric_escape: ($) => numericEscape($, "c_string"),
    ...characterRules("char"),
    ...characterRules("byte"),
    ...stringRules("string"),
    ...stringRules("byte_string"),
    ...stringRules("c_string"),
    ...stringRules("raw_string"),
    ...stringRules("raw_byte_string"),
    ...stringRules("raw_c_string"),
    _literal: ($) =>
      choice(
        ...literals.map((name) =>
          name === "char_literal" || name === "byte_literal"
            ? seq($[name], $._literal_end)
            : $[name],
        ),
      ),
    _function_name: ($) =>
      choice(
        alias($._word, $.identifier),
        $.raw_identifier,
        ...weakIdentifiers($),
      ),
    _identifier: ($) =>
      choice(
        $.identifier,
        $.raw_identifier,
        ...weakIdentifiers($).map((word) => seq(word, $._word_end)),
      ),
    identifier: ($) => seq($._word, $._word_end),
    _word: () => wordPattern,
    _declaration: ($) =>
      choice(
        $.module,
        $.constant_item,
        $.static_item,
        $.trait_item,
        $.trait_impl,
        $.inherent_impl,
        $.extern_block,
        $.function,
        $.use_declaration,
        $.extern_crate,
        $.struct_item,
        $.enumeration,
        $.union_item,
        $.type_alias,
      ),
    visibility: ($) =>
      seq(
        keyword($, "pub"),
        optional(
          seq(
            "(",
            choice(
              keyword($, "self", "super", "crate"),
              seq(keyword($, "in"), alias($._visibility_path, $.simple_path)),
            ),
            ")",
          ),
        ),
      ),
    _visibility_path: ($) =>
      seq(
        keyword($, "self", "super", "crate"),
        repeat(seq("::", $._simple_path_segment)),
      ),
    module: ($) =>
      seq(
        optional(keyword($, "unsafe")),
        keyword($, "mod"),
        field("name", $._identifier),
        choice(
          ";",
          seq("{", repeat($.inner_attribute), repeat($.item), $._close_brace),
        ),
      ),
    use_declaration: ($) => seq(keyword($, "use"), $.use_tree, ";"),
    use_tree: ($) =>
      choice(
        seq($.simple_path, optional($.as_clause)),
        seq(
          optional(seq(optional($.simple_path), "::")),
          choice("*", seq("{", commaList($.use_tree), $._close_brace)),
        ),
      ),
    as_clause: ($) =>
      seq(keyword($, "as"), choice($._identifier, keyword($, "_"))),
    extern_crate: ($) =>
      seq(
        keyword($, "extern"),
        keyword($, "crate"),
        choice(
          seq($._identifier, optional($.as_clause)),
          seq(keyword($, "self"), $.as_clause),
        ),
        ";",
      ),
    struct_item: ($) =>
      seq(
        keyword($, "struct"),
        field("name", $._identifier),
        optional($.generic_params),
        choice(
          seq(optional($.where_clause), choice(";", $.struct_fields)),
          seq($.tuple_fields, optional($.where_clause), ";"),
        ),
      ),
    struct_fields: ($) => seq("{", commaList($.struct_field), $._close_brace),
    struct_field: ($) =>
      seq(
        repeat($.outer_attribute),
        optional($.visibility),
        field("name", $._identifier),
        ":",
        field("type", $._type),
      ),
    tuple_fields: ($) => seq("(", commaList($.tuple_field), ")"),
    tuple_field: ($) =>
      seq(
        repeat($.outer_attribute),
        optional($.visibility),
        field("type", $._type),
      ),
    enumeration: ($) =>
      seq(
        keyword($, "enum"),
        field("name", $._identifier),
        optional($.generic_params),
        optional($.where_clause),
        "{",
        commaList($.enum_variant),
        $._close_brace,
      ),
    enum_variant: ($) =>
      seq(
        repeat($.outer_attribute),
        optional($.visibility),
        field("name", $._identifier),
        optional(choice($.tuple_fields, $.struct_fields)),
        optional(seq("=", field("value", $._expression))),
      ),
    union_item: ($) =>
      seq(
        keyword($, "union"),
        field("name", $._identifier),
        optional($.generic_params),
        optional($.where_clause),
        $.struct_fields,
      ),
    type_alias: ($) =>
      seq(
        $._type_alias_head,
        optional(":"),
        optional($.where_clause),
        "=",
        field("type", $._type),
        optional($.where_clause),
        ";",
      ),
    associated_type_declaration: ($) =>
      seq(
        $._type_alias_head,
        optional(seq(":", optional($.bounds))),
        optional($.where_clause),
        ";",
      ),
    _type_alias_head: ($) =>
      seq(
        keyword($, "type"),
        field("name", $._identifier),
        optional($.generic_params),
      ),
    generic_params: ($) => {
      const life = seq(repeat($.outer_attribute), $.lifetime_param);
      const other = seq(
        repeat($.outer_attribute),
        choice($.type_param, $.const_param),
      );
      return seq("<", leadingCommaList(life, commaList(other)), ">");
    },
    lifetime_param: ($) =>
      seq(
        field("name", $.lifetime_token),
        optional(seq(":", optional($.lifetime_bounds))),
      ),
    type_param: ($) =>
      seq(
        field("name", $._identifier),
        optional(seq(":", optional($.bounds))),
        optional(seq("=", field("default", $._type))),
      ),
    const_param: ($) =>
      seq(
        keyword($, "const"),
        field("name", $._identifier),
        ":",
        field("type", $._type),
        optional(seq("=", field("default", $._const_argument))),
      ),
    _const_argument: ($) => choice($._literal_or_block_const, $._identifier),
    _literal_or_block_const: ($) =>
      choice(
        $.block_expression,
        $.literal_expression,
        alias($._negative_const_literal, $.negation_expression),
      ),
    _negative_const_literal: ($) =>
      seq(field("operator", "-"), field("value", $.literal_expression)),
    where_clause: ($) => seq(keyword($, "where"), commaList($.where_predicate)),
    where_predicate: ($) =>
      choice(
        seq($._lifetime, ":", optional($.lifetime_bounds)),
        seq(optional($.for_lifetimes), $._type, ":", optional($.bounds)),
      ),
    lifetime_bounds: ($) =>
      seq($._lifetime, repeat(seq("+", $._lifetime)), optional("+")),
    bounds: ($) => seq($._bound, repeat(seq("+", $._bound)), optional("+")),
    _bound: ($) => choice($._lifetime, $.trait_bound, $.use_bound),
    trait_bound: ($) => choice($._trait_bound, seq("(", $._trait_bound, ")")),
    _trait_bound: ($) =>
      seq(optional(choice("?", $.for_lifetimes)), $.type_path),
    use_bound: ($) =>
      seq(
        keyword($, "use"),
        "<",
        leadingCommaList(
          $._lifetime,
          commaList(choice($._identifier, keyword($, "Self"))),
        ),
        ">",
      ),
    for_lifetimes: ($) => seq(keyword($, "for"), $.generic_params),
    _type: ($) =>
      choice($._type_no_bounds, $.trait_object_type, $.impl_trait_type),
    _type_no_bounds: ($) =>
      choice(
        $.type_path,
        $.qualified_type_path,
        $.tuple_type,
        $.parenthesized_type,
        $.reference_type,
        $.raw_pointer_type,
        $.slice_type,
        $.array_type,
        $.never_type,
        $.inferred_type,
        $.bare_function_type,
        $.macro_invocation,
        alias($._dyn_one_bound, $.trait_object_type),
        alias($._impl_one_bound, $.impl_trait_type),
        alias($._bare_one_bound, $.trait_object_type),
      ),
    type_path: ($) =>
      seq(
        optional("::"),
        $.type_path_segment,
        repeat(seq("::", $.type_path_segment)),
      ),
    type_path_segment: ($) => $._type_path_segment,
    _type_path_segment: ($) =>
      seq(
        $._path_name,
        optional(seq(optional("::"), choice($.generic_args, $.type_path_fn))),
      ),
    _path_name: pathName,
    type_path_fn: ($) =>
      seq("(", commaList($._type), ")", optional(seq("->", $._type_no_bounds))),
    qualified_type_path: ($) =>
      seq($.qualified_path_type, repeat1(seq("::", $.type_path_segment))),
    qualified_path_type: ($) =>
      seq(
        "<",
        field("type", $._type),
        optional(seq(keyword($, "as"), $.type_path)),
        ">",
      ),
    generic_args: ($) => {
      const bindings = commaList($.associated_type_binding);
      const constArgs = seq(
        $._literal_or_block_const,
        optional(seq(",", leadingCommaList($._generic_const_arg, bindings))),
      );
      return seq(
        alias($._generic_args_start, "<"),
        leadingCommaList(
          $._lifetime,
          leadingCommaList($._type, choice(constArgs, bindings)),
        ),
        ">",
      );
    },
    _generic_const_arg: ($) =>
      choice(
        $._literal_or_block_const,
        alias($._const_arg_path, $.type_path),
        $._inferred_const_arg,
      ),
    _const_arg_path: ($) => alias($._simple_path_segment, $.type_path_segment),
    _inferred_const_arg: ($) =>
      choice(
        $.inferred_type,
        alias($._parenthesized_inferred_const, $.parenthesized_type),
      ),
    _parenthesized_inferred_const: ($) => seq("(", $._inferred_const_arg, ")"),
    associated_type_binding: ($) =>
      seq(
        $._type_path_segment,
        choice(seq("=", $._type), seq(":", optional($.bounds))),
      ),
    reference_type: ($) =>
      seq(
        "&",
        optional(field("lifetime", $._lifetime)),
        optional(keyword($, "mut")),
        field("type", $._type_no_bounds),
      ),
    raw_pointer_type: ($) =>
      seq("*", keyword($, "const", "mut"), field("type", $._type_no_bounds)),
    slice_type: ($) => seq("[", field("element", $._type), "]"),
    array_type: ($) =>
      seq(
        "[",
        field("element", $._type),
        ";",
        field("length", $._expression),
        "]",
      ),
    tuple_type: ($) =>
      seq("(", optional(seq($._type, ",", commaList($._type))), ")"),
    parenthesized_type: ($) => seq("(", $._type, ")"),
    never_type: () => "!",
    inferred_type: ($) => keyword($, "_"),
    _dyn_one_bound: ($) =>
      prec.right(seq(keyword($, "dyn"), optional($.trait_bound))),
    _impl_one_bound: ($) =>
      prec.right(seq(keyword($, "impl"), optional($.trait_bound))),
    _bare_one_bound: ($) => seq(choice("?", $.for_lifetimes), $.type_path),
    impl_trait_type: ($) => seq(keyword($, "impl"), $.bounds),
    trait_object_type: ($) =>
      choice(
        seq(keyword($, "dyn"), $.bounds),
        $.use_bound,
        seq($._bound, "+", optional($.bounds)),
      ),
    bare_function_type: ($) =>
      seq(
        optional($.for_lifetimes),
        optional(keyword($, "unsafe")),
        optional($._extern_qualifier),
        keyword($, "fn"),
        "(",
        optional(
          seq(
            $.bare_function_param,
            repeat(seq(",", $.bare_function_param)),
            optional(
              seq(
                ",",
                optional(alias($._bare_variadic_param, $.bare_function_param)),
              ),
            ),
          ),
        ),
        ")",
        optional(seq("->", $._type_no_bounds)),
      ),
    bare_function_param: ($) =>
      seq(
        repeat($.outer_attribute),
        optional(seq(choice($._identifier, keyword($, "_")), ":")),
        $._type,
      ),
    _bare_variadic_param: ($) => seq(repeat($.outer_attribute), "..."),
    _extern_qualifier: ($) =>
      seq(
        keyword($, "extern"),
        optional(choice($.string_literal, $.raw_string_literal)),
      ),
    macro_invocation: ($) =>
      seq(field("path", $.simple_path), "!", field("tree", $.delim_token_tree)),
    function: ($) =>
      seq(signature($, $.function_parameters), field("body", bodyBlock($))),
    _method_signature: ($) =>
      signature($, alias($._method_parameters, $.function_parameters)),
    _trait_declaration_signature: ($) =>
      signature(
        $,
        alias($._trait_declaration_parameters, $.function_parameters),
      ),
    _extern_fn_declaration: ($) =>
      declaration($, alias($._external_parameters, $.function_parameters)),
    function_parameters: ($) =>
      parameters(
        $.function_param,
        alias($.variadic_param, $.function_param),
        null,
      ),
    _method_parameters: ($) =>
      parameters(
        $.function_param,
        alias($.variadic_param, $.function_param),
        alias($._receiver_param, $.function_param),
      ),
    _trait_declaration_parameters: ($) =>
      parameters(
        alias($.trait_param, $.function_param),
        alias($.trait_variadic_param, $.function_param),
        alias($._receiver_param, $.function_param),
      ),
    _external_parameters: ($) =>
      parameters(
        alias($.external_param, $.function_param),
        alias($.external_variadic_param, $.function_param),
        null,
      ),
    _receiver_param: ($) => seq(repeat($.outer_attribute), $.self_param),
    _declaration_pattern: ($) =>
      choice(alias($.parameter_name, $.identifier_pattern), $.wildcard_pattern),
    parameter_name: ($) => field("name", $._identifier),
    _trait_declaration_pattern: ($) =>
      choice(
        $._declaration_pattern,
        alias($.mut_parameter_name, $.identifier_pattern),
      ),
    mut_parameter_name: ($) =>
      seq(keyword($, "mut"), field("name", $._identifier)),
    variadic_param: ($) => parameter($, $._parameter_pattern, "..."),
    trait_variadic_param: ($) =>
      parameter($, $._trait_declaration_pattern, "..."),
    external_variadic_param: ($) =>
      seq(
        repeat($.outer_attribute),
        optional(seq(field("pattern", $._declaration_pattern), ":")),
        "...",
      ),
    external_param: ($) => typed($, $._declaration_pattern),
    trait_param: ($) => typed($, $._trait_declaration_pattern),
    function_param: ($) => typed($, $._parameter_pattern),
    self_param: ($) =>
      choice(
        seq(
          optional(seq("&", optional($._lifetime))),
          optional(keyword($, "mut")),
          keyword($, "self"),
        ),
        seq(
          optional(keyword($, "mut")),
          keyword($, "self"),
          ":",
          field("type", $._type),
        ),
      ),
    constant_item: ($) =>
      constantDefinition(
        $,
        constantDeclaration($, choice($._identifier, keyword($, "_"))),
      ),
    _const_declaration: ($) => constantDeclaration($, $._identifier),
    static_item: ($) =>
      seq($._static_declaration, "=", field("value", $._expression), ";"),
    _static_declaration: ($) =>
      seq(
        optional(itemSafety($)),
        keyword($, "static"),
        optional(keyword($, "mut")),
        field("name", $._identifier),
        ":",
        field("type", $._type),
      ),
    trait_item: ($) =>
      seq(
        optional(keyword($, "unsafe")),
        keyword($, "trait"),
        field("name", $._identifier),
        optional($.generic_params),
        optional(seq(":", optional($.bounds))),
        optional($.where_clause),
        "{",
        repeat($.inner_attribute),
        repeat($.associated_item),
        $._close_brace,
      ),
    inherent_impl: ($) =>
      seq(
        keyword($, "impl"),
        optional($.generic_params),
        field("type", $._type),
        implBody($, $._inherent_item),
      ),
    trait_impl: ($) =>
      seq(
        optional(keyword($, "unsafe")),
        keyword($, "impl"),
        optional($.generic_params),
        optional("!"),
        field("trait", $.type_path),
        keyword($, "for"),
        field("type", $._type),
        implBody($, $._trait_impl_item),
      ),
    associated_item: ($) =>
      associatedItem(
        $,
        choice(
          alias($.trait_function_declaration, $.function),
          alias($.impl_function, $.function),
          alias($.trait_constant, $.constant_item),
          alias($.associated_type_declaration, $.type_alias),
        ),
      ),
    _inherent_item: ($) => associatedItem($, $._impl_member),
    _trait_impl_item: ($) =>
      associatedItem($, choice($._impl_member, $.type_alias)),
    _impl_member: ($) =>
      choice(
        alias($.impl_function, $.function),
        alias($.impl_constant, $.constant_item),
      ),
    impl_function: ($) => seq($._method_signature, field("body", bodyBlock($))),
    impl_constant: ($) => constantDefinition($, $._const_declaration),
    trait_function_declaration: ($) => seq($._trait_declaration_signature, ";"),
    trait_constant: ($) =>
      seq(
        $._const_declaration,
        optional(seq("=", field("value", $._expression))),
        ";",
      ),
    extern_block: ($) =>
      seq(
        keyword($, "unsafe"),
        $._extern_qualifier,
        "{",
        repeat($.inner_attribute),
        repeat($.external_item),
        $._close_brace,
      ),
    external_item: ($) =>
      seq(
        repeat($.outer_attribute),
        choice(
          $.macro_invocation_semi,
          seq(
            optional($.visibility),
            choice(
              alias($.extern_function, $.function),
              alias($.extern_static, $.static_item),
            ),
          ),
        ),
      ),
    extern_function: ($) =>
      seq(optional(itemSafety($)), $._extern_fn_declaration, ";"),
    extern_static: ($) => seq($._static_declaration, ";"),
    macro_rules_definition: ($) =>
      seq(
        keyword($, "macro_rules"),
        "!",
        field("name", $._identifier),
        choice(
          seq("(", $._macro_rules, ")", ";"),
          seq("[", $._macro_rules, "]", ";"),
          seq("{", $._macro_rules, $._close_brace),
        ),
      ),
    _macro_rules: ($) =>
      seq($.macro_rule, repeat(seq(";", $.macro_rule)), optional(";")),
    macro_rule: ($) =>
      seq(
        field("matcher", $.macro_matcher),
        "=>",
        field("transcriber", $.macro_transcriber),
      ),
    macro_matcher: ($) => delimited($, repeat($._macro_match)),
    _macro_match: ($) =>
      choice(
        $._matcher_token,
        $.macro_matcher,
        $.macro_binding,
        $.matcher_repetition,
      ),
    macro_binding: ($) =>
      seq(
        "$",
        field("name", $._macro_binding_name),
        ":",
        field("fragment", $.macro_frag_spec),
      ),
    macro_frag_spec: ($) => keyword($, ...fragments),
    matcher_repetition: ($) =>
      seq("$", "(", repeat1($._macro_match), ")", repetitionEnd($)),
    macro_transcriber: ($) => delimited($, transcriberTokens($)),
    _transcriber_token: ($) =>
      choice(
        $._matcher_token,
        $.macro_transcriber,
        $.macro_reference,
        $.transcriber_repetition,
      ),
    macro_reference: ($) => seq("$", field("name", $._macro_name)),
    transcriber_repetition: ($) =>
      seq("$", "(", transcriberTokens($), ")", repetitionEnd($)),
    _prefix_range: ($) => alias($._range_tail, $.range_expression),
    _condition_prefix_range: ($) =>
      alias($._condition_range_tail, $.range_expression),
    _range_tail: ($) => {
      const end = field("end", choice($._value_boolean, $._prefix_range));
      return choice(seq("..", optional(end)), seq("..=", end));
    },
    _condition_range_tail: ($) => {
      const end = field(
        "end",
        choice($._condition_boolean, $._condition_prefix_range),
      );
      return choice(
        "..",
        seq("..", $._range_end_start, optional(end)),
        seq("..=", $._range_end_start, end),
      );
    },
    ...operators("value"),
    ...operators("condition"),
    ...operators("statement"),
    attributed_expression: ($) =>
      seq(
        repeat1($.outer_attribute),
        choice(
          $._value_attributable,
          $._expression_with_block,
          $._inner_attributed_expression,
        ),
      ),
    _element: ($) => choice(elementValue($), $.attributed_expression),
    _attributed_statement_value: ($) =>
      seq(
        repeat1($.outer_attribute),
        choice(
          $._statement_attributable,
          alias($._inner_async, $.async_block_expression),
        ),
      ),
    _primary: ($) =>
      choice(
        $.literal_expression,
        $.path_expression,
        $.grouped_expression,
        $.tuple_expression,
        $.array_expression,
        $.break_expression,
        $.return_expression,
        $.continue_expression,
        $.underscore_expression,
        $.macro_invocation,
        $.async_block_expression,
      ),
    literal_expression: ($) => choice($._literal, keyword($, "true", "false")),
    _expression_path: ($) =>
      choice($.path_in_expression, $.qualified_path_in_expression),
    path_expression: ($) => $._expression_path,
    path_in_expression: ($) =>
      seq(
        optional("::"),
        $.path_expr_segment,
        repeat(seq("::", $.path_expr_segment)),
      ),
    path_expr_segment: ($) => pathSegment($, $._path_name),
    _method_segment: ($) => prec(16, pathSegment($, pathName($))),
    qualified_path_in_expression: ($) =>
      seq($.qualified_path_type, repeat1(seq("::", $.path_expr_segment))),
    grouped_expression: ($) => seq("(", $._expression, ")"),
    tuple_expression: ($) =>
      seq("(", optional(seq($._element, ",", commaList($._element))), ")"),
    array_expression: ($) =>
      seq(
        "[",
        choice(
          commaList($._element),
          seq(
            field("value", elementValue($)),
            ";",
            field("length", $._expression),
          ),
        ),
        "]",
      ),
    call_arguments: ($) => seq("(", commaList($._element), ")"),
    struct_expression: ($) =>
      prec(
        1,
        seq(
          field("path", $.path_in_expression),
          "{",
          optional(
            choice(
              $.struct_base,
              seq(
                $.struct_expr_field,
                repeat(seq(",", $.struct_expr_field)),
                optional(seq(",", optional($.struct_base))),
              ),
            ),
          ),
          $._close_brace,
        ),
      ),
    struct_base: ($) => seq("..", $._expression),
    struct_expr_field: ($) =>
      seq(
        repeat($.outer_attribute),
        choice(
          field("name", $._identifier),
          seq(
            field("name", structFieldName($)),
            ":",
            field("value", $._expression),
          ),
        ),
      ),
    underscore_expression: ($) => keyword($, "_"),
    _condition_closure: ($) => closure($, $._condition_expression),
    _condition_break: ($) =>
      choice(
        alias($._break_before_body, "break"),
        seq(
          keyword($, "break"),
          alias($._break_label_before_body, $.lifetime_token),
        ),
      ),
    return_expression: ($) =>
      prec.right(
        seq(keyword($, "return"), optional(field("value", $._expression))),
      ),
    break_expression: ($) =>
      prec.right(
        seq(
          keyword($, "break"),
          optional($.lifetime_token),
          optional(field("value", $._expression)),
        ),
      ),
    continue_expression: ($) =>
      seq(keyword($, "continue"), optional($.lifetime_token)),
    closure_expression: ($) => closure($, $._expression),
    closure_param: ($) =>
      seq(
        repeat($.outer_attribute),
        field("pattern", $._pattern_no_alt),
        optional(seq(":", field("type", $._type))),
      ),
    _attributed_block: ($) =>
      seq(
        repeat1($.outer_attribute),
        choice($._expression_with_block, $._inner_attributed_block),
      ),
    _expression_with_block: ($) =>
      choice(
        $.block_expression,
        $.const_block_expression,
        $.unsafe_block_expression,
        $.if_expression,
        $.loop_expression,
        $.match_expression,
      ),
    _inner_attributed_expression: ($) =>
      choice(
        $._inner_attributed_block,
        alias($._inner_async, $.async_block_expression),
      ),
    _inner_attributed_block: ($) =>
      choice(
        innerBlock($),
        alias($._inner_const, $.const_block_expression),
        alias($._inner_unsafe, $.unsafe_block_expression),
        alias($._inner_match, $.match_expression),
        alias($._inner_labeled_block, $.loop_expression),
      ),
    _inner_const: ($) => seq(keyword($, "const"), innerBlock($)),
    _inner_unsafe: ($) => seq(keyword($, "unsafe"), innerBlock($)),
    _inner_async: ($) => asyncBlock($, innerBlock($)),
    _inner_match: ($) => matchExpression($, repeat1($.inner_attribute)),
    _inner_labeled_block: ($) => seq($.loop_label, innerBlock($)),
    block_with_inner: ($) =>
      seq(
        "{",
        repeat1($.inner_attribute),
        optional($._statements),
        $._close_brace,
      ),
    block_expression: ($) => seq("{", optional($._statements), $._close_brace),
    _statements: ($) =>
      choice(
        repeat1($._statement),
        seq(repeat($._statement), field("value", $._statement_value)),
      ),
    const_block_expression: ($) => seq(keyword($, "const"), $.block_expression),
    unsafe_block_expression: ($) =>
      seq(keyword($, "unsafe"), $.block_expression),
    async_block_expression: ($) => asyncBlock($, $.block_expression),
    _statement: ($) =>
      choice(
        $.empty_statement,
        $.item,
        $.let_statement,
        $.expression_statement,
      ),
    empty_statement: () => ";",
    let_statement: ($) =>
      seq(
        repeat($.outer_attribute),
        keyword($, "let"),
        field("pattern", $._pattern_no_alt),
        optional(seq(":", field("type", $._type))),
        optional(
          seq(
            "=",
            choice(
              field("value", $._expression),
              seq(
                field("value", $._let_else_value),
                alias($._let_else, "else"),
                field("alternative", $.block_expression),
              ),
            ),
          ),
        ),
        ";",
      ),
    _statement_value: ($) =>
      choice(
        prec(1, $.macro_invocation),
        $._statement_expression,
        alias($._inner_async, $.async_block_expression),
        alias($._attributed_statement_value, $.attributed_expression),
      ),
    expression_statement: ($) =>
      choice(
        seq($._statement_value, ";"),
        prec.right(
          seq(
            choice(
              $._expression_with_block,
              $._inner_attributed_block,
              alias($._attributed_block, $.attributed_expression),
            ),
            optional(";"),
          ),
        ),
      ),
    if_expression: ($) =>
      prec.right(
        seq(
          keyword($, "if"),
          field("condition", $.conditions),
          field("consequence", $.block_expression),
          optional(
            seq(
              keyword($, "else"),
              field("alternative", choice($.block_expression, $.if_expression)),
            ),
          ),
        ),
      ),
    conditions: ($) => choice($._condition_expression, $.let_chain),
    let_chain: ($) => letChain($._chain_operand, $.let_condition),
    _chain_operand: ($) =>
      choice($._condition_comparable, $._condition_prefix_range),
    let_condition: ($) => letCondition($, $._chain_operand),
    match_conditions: ($) => choice($._expression, $.match_guard_chain),
    match_guard_chain: ($) =>
      letChain($._match_guard_operand, $.match_guard_condition),
    _match_guard_operand: ($) => choice($._value_comparable, $._prefix_range),
    match_guard_condition: ($) => letCondition($, $._match_guard_operand),
    loop_expression: ($) =>
      choice(
        seq(
          optional($.loop_label),
          choice(
            seq(keyword($, "loop"), bodyBlock($)),
            seq(
              keyword($, "while"),
              field("condition", $.conditions),
              bodyBlock($),
            ),
            seq(
              keyword($, "for"),
              field("pattern", $.pattern),
              keyword($, "in"),
              field("iterator", $._condition_expression),
              bodyBlock($),
            ),
          ),
        ),
        seq($.loop_label, $.block_expression),
      ),
    loop_label: ($) => seq($.lifetime_token, ":"),
    match_expression: ($) => matchExpression($),
    match_arm: ($) =>
      seq(
        $._match_arm_head,
        choice(
          seq(field("value", $._statement_expression), ","),
          seq(field("value", $._expression_with_block), optional(",")),
        ),
      ),
    last_match_arm: ($) =>
      seq($._match_arm_head, field("value", $._statement_expression)),
    _match_arm_head: ($) =>
      seq(
        repeat($.outer_attribute),
        field("pattern", $.pattern),
        optional(seq(keyword($, "if"), field("guard", $.match_conditions))),
        "=>",
      ),
    pattern: ($) => alternatives($._pattern_no_alt),
    _pattern_no_alt: ($) =>
      choice($._non_path_pattern, $.path_pattern, ranges($)),
    _parameter_pattern: ($) =>
      choice(
        $._non_path_pattern,
        ranges($),
        alias($._parameter_path_pattern, $.path_pattern),
      ),
    _non_path_pattern: ($) =>
      choice($.identifier_pattern, $._non_binding_pattern),
    _non_binding_pattern: ($) =>
      choice(
        $.literal_pattern,
        $.wildcard_pattern,
        $.reference_pattern,
        $.tuple_pattern,
        $.grouped_pattern,
        $.slice_pattern,
        $.struct_pattern,
        $.tuple_struct_pattern,
        $.macro_invocation,
      ),
    identifier_pattern: ($) =>
      binding($, optional(subpattern($._pattern_no_alt))),
    wildcard_pattern: ($) => keyword($, "_"),
    rest_pattern: () => "..",
    literal_pattern: ($) => seq(optional("-"), $.literal_expression),
    path_pattern: ($) => $._expression_path,
    _parameter_path_pattern: ($) =>
      choice(
        $.qualified_path_in_expression,
        alias($._parameter_path_segments, $.path_in_expression),
      ),
    _parameter_path_segments: ($) => {
      const next = seq("::", $.path_expr_segment);
      return choice(
        seq("::", $.path_expr_segment, repeat(next)),
        seq($.path_expr_segment, repeat1(next)),
        alias($._single_parameter_segment, $.path_expr_segment),
      );
    },
    _single_parameter_segment: ($) =>
      choice(
        keyword($, "Self", "super", "crate"),
        seq($._path_name, "::", choice($.generic_args, $.type_path_fn)),
      ),
    reference_pattern: ($) =>
      seq(
        choice("&", "&&"),
        optional(keyword($, "mut")),
        choice(
          $._non_path_pattern,
          $.path_pattern,
          alias($._obsolete_range_pattern, $.range_pattern),
        ),
      ),
    grouped_pattern: ($) => seq("(", $.pattern, ")"),
    tuple_pattern: ($) =>
      seq(
        "(",
        optional(
          choice(
            $.rest_pattern,
            seq(alias($._rest_element, $.pattern), ",", commaList($.pattern)),
            seq(
              $.pattern,
              ",",
              elements($.pattern, alias($._rest_element, $.pattern)),
            ),
          ),
        ),
        ")",
      ),
    _rest_element: ($) => $.rest_pattern,
    slice_pattern: ($) =>
      seq(
        "[",
        elements(
          alias($._slice_element, $.pattern),
          alias($._slice_rest, $.pattern),
        ),
        "]",
      ),
    _slice_element: ($) => alternatives($._slice_pattern_no_alt),
    _slice_pattern_no_alt: ($) =>
      choice(
        $._non_binding_pattern,
        alias($.slice_binding, $.identifier_pattern),
        $.path_pattern,
        $.range_pattern,
        alias($._obsolete_range_pattern, $.range_pattern),
      ),
    slice_binding: ($) =>
      binding($, optional(subpattern($._slice_pattern_no_alt))),
    _slice_rest: ($) =>
      choice($.rest_pattern, alias($.slice_rest_binding, $.identifier_pattern)),
    slice_rest_binding: ($) => binding($, subpattern($.rest_pattern)),
    tuple_struct_pattern: ($) =>
      seq(
        field("path", $.path_in_expression),
        "(",
        elements($.pattern, alias($._rest_element, $.pattern)),
        ")",
      ),
    struct_pattern: ($) =>
      seq(
        field("path", $.path_in_expression),
        "{",
        optional(
          choice(
            $.rest_pattern,
            seq(
              $.struct_pattern_field,
              repeat(seq(",", $.struct_pattern_field)),
              optional(seq(",", optional($.rest_pattern))),
            ),
          ),
        ),
        $._close_brace,
      ),
    struct_pattern_field: ($) =>
      seq(
        repeat($.outer_attribute),
        choice(
          seq(
            field("name", structFieldName($)),
            ":",
            field("pattern", $.pattern),
          ),
          seq(
            optional(keyword($, "ref")),
            optional(keyword($, "mut")),
            field("name", $._identifier),
          ),
        ),
      ),
    range_pattern: ($) =>
      seq($._range_pattern_bound, choice("..", "..="), $._range_pattern_bound),
    _open_range_pattern: ($) =>
      choice(
        seq($._range_pattern_bound, ".."),
        seq(choice("..", "..="), $._range_pattern_bound),
      ),
    _obsolete_range_pattern: ($) =>
      seq($._range_pattern_bound, "...", $._range_pattern_bound),
    _range_pattern_bound: ($) => choice($.literal_pattern, $._expression_path),
  },
});
