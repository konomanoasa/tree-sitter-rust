import tokens from "./src/tokens.json" with { type: "json" };
import { identifierContinue, identifierStart } from "./unicode/identifiers.js";
import { characterClass } from "./unicode/ranges.js";

const keyword = ($, ...words) =>
  seq(words.length === 1 ? words[0] : choice(...words), $._word_end);
// The scanner declines these where Rust lexes a longer token.
const rangeDots = ($) => alias($._range_dots, "..");
const colon = ($) => alias($._colon, ":");
const bang = ($) => alias($._bang, "!");
const slash = ($) => alias($._slash, "/");
const pound = ($) => alias($._pound, "#");
const fatArrow = ($) => alias($._fat_arrow, "=>");
const greaterThan = ($) => alias($._greater_than, ">");
const equals = ($) => alias($._equals, "=");
const rangeOperator = ($) => choice(rangeDots($), "..=");
const separated1 = (separator, rule) =>
  seq(rule, repeat(seq(separator, rule)), optional(separator));
const commaList = (rule) => optional(separated1(",", rule));
const commaListWithTail = (rule, tail, first = rule) =>
  seq(first, repeat(seq(",", rule)), optional(seq(",", optional(tail))));
const leadingCommaList = (first, later) =>
  seq(repeat(seq(first, ",")), choice(first, later));

const segmentedPath = (segment) =>
  seq(optional("::"), segment, repeat(seq("::", segment)));
const qualifiedPath = ($, segment) =>
  seq($.qualified_path_type, repeat1(seq("::", segment)));
const pathName = ($) =>
  choice($._identifier, keyword($, "self", "Self", "super", "crate"));
const simplePathKeyword = ($) => keyword($, "crate", "self", "super");
const pathCall = ($, args) => seq(field("function", $.path_expression), args);
const bracedStruct = ($, ...members) =>
  seq(field("path", $.path_in_expression), "{", ...members, $._close_brace);
const namedFieldValue = ($, value) =>
  seq(field("name", structFieldName($)), colon($), field("value", value));
const structFieldName = ($) =>
  choice($._identifier, alias($._numeric_field_name, $.tuple_index));
const itemSafety = ($) => keyword($, "safe", "unsafe");
const colonBounds = ($, bounds = $.bounds) => seq(colon($), optional(bounds));

const weakIdentifiers = ($) =>
  ["macro_rules", "raw", "safe", "union"].map((word) =>
    alias(word, $.identifier),
  );

const declaration = ($, parameters, fn = $._qualified_fn) =>
  seq(
    fn,
    field("name", $._function_name),
    optional($.generic_params),
    parameters,
    optional(seq("->", field("return_type", $._type))),
    optional($.where_clause),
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
  seq(repeat($.outer_attribute), field("pattern", pattern), colon($), type);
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
const delimited = ($, body, ...terminator) =>
  choice(
    seq("(", body, ")", ...terminator),
    seq("[", body, "]", ...terminator),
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
    equals($),
    field("value", value),
  );

const constantDeclaration = ($, name) =>
  seq(
    keyword($, "const"),
    field("name", name),
    colon($),
    field("type", $._type),
  );
const initializer = ($) => seq(equals($), field("value", $._expression));
const constantDefinition = ($, head) => seq(head, initializer($), ";");

const itemBody = ($, item) =>
  seq("{", repeat($.inner_attribute), repeat(item), $._close_brace);
const implBody = ($, item) =>
  seq(optional($.where_clause), itemBody($, alias(item, $.associated_item)));

const associatedItem = ($, member) =>
  seq(
    repeat($.outer_attribute),
    choice($.macro_invocation_semi, seq(optional($.visibility), member)),
  );

const closure = ($, body) => prec.right(seq($._closure_head, body));

// Fork on the word boundary before an angle. Separate parse states let the
// lexer read `<<` as two path delimiters or a single shift operator.
function jumpValue($, word, operandHead, ...label) {
  return prec.right(
    seq(
      choice(keyword($, word), seq(operandHead, $._jump_angle_end)),
      ...label,
      field("value", $._expression),
    ),
  );
}

const jumpHead = ($, word) => seq(word, choice($._word_end, $._jump_angle_end));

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
  const rightPrefix = restricted ? "_condition_" : "_value_";
  const rangeTail = ($) => $[`${rightPrefix}range_tail`];
  const prefixRange = ($) => $[`${rightPrefix}prefix_range`];
  const rightRange = (name) => ($) =>
    alias($[`${rightPrefix}${name}`], $.range_expression);
  const rightStrong = ($) =>
    choice($[`${rightPrefix}strong`], prefixRange($), $[`${rightPrefix}ended`]);
  // The end value of a prefix range owns every tighter operator after it, so
  // a unary or binary form ending in one is not a strong operand.
  const endlessRight = ($) =>
    choice($[`${rightPrefix}strong`], rightRange("endless_operand_range")($));
  const endedRight = ($) =>
    choice(rightRange("ended_operand_range")($), $[`${rightPrefix}ended`]);
  const rightBoolean = ($) =>
    choice($[`${rightPrefix}boolean`], prefixRange($));
  const receiver = ($) =>
    choice(
      postfix($),
      context === "value" ? $._value_block : $._expression_with_block,
    );
  const callable = statement ? postfix : receiver;
  function form(name, body, qualifier = "") {
    const key = prefix + qualifier + name;
    rules[key] = body;
    return ($) => alias($[key], $[name]);
  }
  // An untyped closure or a valued jump absorbs following operators. Carry
  // that property up the right edge without admitting the result on the left.
  const openRight =
    (level, range = "open_range_tail") =>
    ($) =>
      choice($[`${rightPrefix}open_${level}`], rightRange(range)($));
  function withOpenRight(
    name,
    production,
    right = rightStrong,
    open = openRight("strong"),
  ) {
    return {
      closed: form(name, ($) => production($, right)),
      open: form(name, ($) => production($, open), "open_"),
    };
  }
  const withRangeRight = (name, production) => ({
    ...withOpenRight(
      name,
      production,
      endlessRight,
      openRight("strong", "open_operand_range"),
    ),
    ended: form(name, ($) => production($, endedRight), "ended_"),
  });
  const unary = (name, production) => {
    if (!statement) return withRangeRight(name, production);
    const value = (qualifier) => ($) =>
      alias($[`_value_${qualifier}${name}`], $[name]);
    return { closed: value(""), open: value("open_"), ended: value("ended_") };
  };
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
    unary("borrow_expression", ($, right) =>
      prec.right(
        13,
        seq(
          choice("&", "&&"),
          optional($._borrow_qualifier),
          field("value", right($)),
        ),
      ),
    ),
    unary("dereference_expression", ($, right) =>
      prec.right(13, seq("*", field("value", right($)))),
    ),
    unary("negation_expression", ($, right) =>
      prec.right(
        13,
        seq(field("operator", choice("-", "!")), field("value", right($))),
      ),
    ),
  ];
  const cast = form("type_cast_expression", ($) =>
    prec.left(
      12,
      seq(
        field("value", strong($)),
        keyword($, "as"),
        field("type", $._type_no_bounds),
      ),
    ),
  );
  const arithmetic = withRangeRight(
    "arithmetic_or_logical_expression",
    ($, right) =>
      choice(
        prec.left(11, binary($, strong, choice("*", "%", slash($)), right)),
        prec.left(10, binary($, strong, choice("+", "-"), right)),
        prec.left(
          9,
          binary($, strong, choice("<<", alias($._shift_right, ">>")), right),
        ),
        prec.left(8, binary($, strong, "&", right)),
        prec.left(7, binary($, strong, "^", right)),
        prec.left(6, binary($, strong, "|", right)),
      ),
  );
  const primary = ($) =>
    restricted
      ? [
          $._primary,
          alias($._condition_break, $.break_expression),
          alias($._typed_closure, $.closure_expression),
        ]
      : [
          $._primary,
          alias($._typed_closure, $.closure_expression),
          $.struct_expression,
        ];
  rules[`${prefix}postfix`] = ($) =>
    choice(...postfixForms.map((f) => f($)), ...primary($));
  rules[`${prefix}strong`] = ($) =>
    choice(
      ...unaryForms.map((f) => f.closed($)),
      cast($),
      arithmetic.closed($),
      callable($),
    );
  rules[`${prefix}ended`] = ($) =>
    choice(...unaryForms.map((f) => f.ended($)), arithmetic.ended($));
  if (!restricted) {
    rules[`${prefix}attributable`] = ($) =>
      choice(
        ...unaryForms.map((f) => f.closed($)),
        postfix($),
        ...unaryForms.map((f) => f.ended($)),
        ...unaryForms.map((f) => f.open($)),
        $._value_open_primary,
      );
  }
  if (!statement)
    rules[`${prefix}open_primary`] = ($) =>
      choice(
        restricted
          ? alias($._condition_closure, $.closure_expression)
          : $.closure_expression,
        alias($._return_value, $.return_expression),
        alias($._break_value, $.break_expression),
      );
  rules[`${prefix}open_strong`] = ($) =>
    choice(
      $[`${rightPrefix}open_primary`],
      ...unaryForms.map((f) => f.open($)),
      arithmetic.open($),
    );
  const compare = withOpenRight("comparison_expression", ($, right) =>
    prec.left(
      5,
      binary(
        $,
        strong,
        choice(
          alias($._equal_equal, "=="),
          "!=",
          alias($._less_than, "<"),
          greaterThan($),
          "<=",
          alias($._greater_equal, ">="),
        ),
        right,
      ),
    ),
  );
  rules[`${prefix}comparable`] = ($) =>
    choice(strong($), compare.closed($), $[`${prefix}ended`]);
  rules[`${prefix}open_comparable`] = ($) =>
    choice($[`${prefix}open_strong`], compare.open($));
  const logic = withOpenRight(
    "lazy_boolean_expression",
    ($, right) =>
      choice(
        prec.left(4, binary($, boolean, "&&", right)),
        prec.left(3, binary($, boolean, "||", right)),
      ),
    rightBoolean,
    openRight("boolean"),
  );
  rules[`${prefix}boolean`] = ($) => choice(comparable($), logic.closed($));
  if (!statement)
    rules[`${prefix}chain_operand`] = ($) =>
      choice(
        comparable($),
        prefixRange($),
        $[`${prefix}open_comparable`],
        rightRange("open_range_tail")($),
      );
  rules[`${prefix}open_boolean`] = ($) =>
    choice($[`${prefix}open_comparable`], logic.open($));
  const range = form("range_expression", ($) =>
    prec.right(2, seq(field("start", boolean($)), rangeTail($))),
  );
  rules[`${prefix}ranged`] = ($) =>
    choice(boolean($), prefixRange($), range($));
  const assignee = ($) =>
    choice(ranged($), restricted ? $._non_struct_assignee : $._nested_assignee);
  const assign = form("assignment_expression", ($) =>
    prec.right(1, binary($, assignee, equals($), expr)),
  );
  const compound = form("compound_assignment_expression", ($) =>
    prec.right(
      1,
      binary(
        $,
        ranged,
        choice(
          "+=",
          "-=",
          "*=",
          "/=",
          "%=",
          "&=",
          "|=",
          "^=",
          "<<=",
          alias($._shift_right_assign, ">>="),
        ),
        expr,
      ),
    ),
  );
  rules[context === "value" ? "_expression" : `${prefix}expression`] = ($) =>
    choice(ranged($), assign($), compound($), $[`${prefix}open_expression`]);
  rules[`${prefix}open_expression`] = ($) =>
    choice(
      $[`${prefix}open_boolean`],
      alias($[`${prefix}open_range`], $.range_expression),
      rightRange("open_range_tail")($),
    );
  rules[`${prefix}open_range`] = ($) =>
    prec.right(
      2,
      seq(field("start", boolean($)), $[`${rightPrefix}open_range_tail`]),
    );
  if (context === "value") {
    rules._let_else_value = ($) =>
      choice(
        comparable($),
        prefixRange($),
        range($),
        assign($),
        compound($),
        $._value_open_comparable,
        alias($._value_open_range, $.range_expression),
        rightRange("open_range_tail")($),
      );
  }
  return rules;
}

// Range tails after a start or as a prefix. In a condition, an end must follow
// a scanner mark, which is never given before a block, so the block stays the
// body. A prefix range operand of a unary or binary operator is split by what
// ends its right edge; its scanner mark sits right after `..` and forks on an
// angle, as for a jump without a value.
function rangeRules(context) {
  const prefix = `_${context}_`;
  const condition = context === "condition";
  const range = (name) => ($) =>
    alias($[`${prefix}${name}`], $.range_expression);
  const rangeEnd = (...ends) => prec.dynamic(1, field("end", choice(...ends)));
  const endStart = ($) => (condition ? [$._range_end_start] : []);
  const bare = ($) => (condition ? [rangeDots($)] : []);
  const operandOperator = ($) =>
    choice(
      seq(
        rangeOperator($),
        condition ? $._range_end_start : optional($._range_end_start),
      ),
      seq($._range_operand_head, $._range_angle_end),
    );
  return {
    [`${prefix}prefix_range`]: range("range_tail"),
    [`${prefix}range_tail`]: ($) => {
      const end = rangeEnd($[`${prefix}boolean`], $[`${prefix}prefix_range`]);
      return choice(
        ...bare($),
        seq(rangeDots($), ...endStart($), optional(end)),
        seq("..=", ...endStart($), end),
      );
    },
    [`${prefix}open_range_tail`]: ($) =>
      seq(
        rangeOperator($),
        ...endStart($),
        field(
          "end",
          choice($[`${prefix}open_boolean`], range("open_range_tail")($)),
        ),
      ),
    [`${prefix}endless_operand_range`]: ($) =>
      choice(
        ...bare($),
        seq(rangeDots($), choice($._range_end_start, $._range_angle_end)),
        seq(
          rangeOperator($),
          $._range_end_start,
          rangeEnd(range("endless_operand_range")($)),
        ),
      ),
    [`${prefix}ended_operand_range`]: ($) =>
      seq(
        operandOperator($),
        rangeEnd($[`${prefix}boolean`], range("ended_operand_range")($)),
      ),
    [`${prefix}open_operand_range`]: ($) =>
      seq(
        operandOperator($),
        field(
          "end",
          choice($[`${prefix}open_boolean`], range("open_operand_range")($)),
        ),
      ),
  };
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
  "!=",
  "%=",
  "&&",
  "&=",
  "*=",
  "+=",
  "-=",
  "->",
  "/=",
  "::",
  "<-",
  "<<",
  "<=",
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
  ";",
  "<",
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
    [$._inferred_length, $._non_struct_assignee],
    [$._close_brace, $._brace_macro_item_tree],
    [$._declaration_pattern, $._non_binding_pattern],
    [$._path_name, $.slice_binding],
    [$.mut_parameter_name, $.identifier_pattern],
    [$.parameter_name, $.identifier_pattern],
    [$._method_parameters, $._trait_declaration_parameters],
    [$.path_expr_segment, $._single_parameter_segment],
    [$._identifier, $.macro_rules_definition],
    [$._return_operand_head, $.return_expression],
    [$._break_operand_head, $.break_expression],
    [$._value_open_range_tail, $._value_range_tail],
    [$._condition_open_range_tail, $._condition_range_tail],
    [$._range_operand_head, $._value_endless_operand_range],
    [$._range_operand_head, $._condition_endless_operand_range],
    [
      $._value_endless_operand_range,
      $._value_ended_operand_range,
      $._value_open_operand_range,
    ],
    [
      $._condition_endless_operand_range,
      $._condition_ended_operand_range,
      $._condition_open_operand_range,
    ],
    [$._value_boolean, $._value_chain_operand],
    [$.type_param, $._path_name],
    [$.bare_function_type],
    [$.identifier_pattern],
    [$.qualified_type_path],
    [$.type_path],
    [$._type_no_bounds, $._prefixed_trait_bound],
    [$._trait_bound, $._prefixed_trait_bound],
    [$._trait_bound, $._bare_one_bound],
    [$._bound, $._impl_one_bound],
    [$._bound, $._dyn_one_bound],
    [$.visibility],
    [$.macro_invocation_semi, $.delim_token_tree],
    [$._trait_bound, $._type_no_bounds],
    [$._condition_boolean, $._condition_chain_operand],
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
        seq(pound($), "!", "[", $.attr, "]"),
      ),
    outer_attribute: ($) =>
      choice(
        $.outer_line_doc,
        $.outer_block_doc,
        seq(pound($), "[", $.attr, "]"),
      ),
    attr: ($) =>
      choice($._attr_body, seq(keyword($, "unsafe"), "(", $._attr_body, ")")),
    _attr_body: ($) =>
      seq(
        field("path", $.simple_path),
        optional(
          choice(
            field("input", $.delim_token_tree),
            seq(equals($), field("input", $._expression)),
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

    simple_path: ($) => segmentedPath($._simple_path_segment),
    _simple_path_segment: ($) => choice($._identifier, simplePathKeyword($)),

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
    _nested_tree: ($) => delimited($, treeContents($)),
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
        alias($._equal_equal, "=="),
        fatArrow($),
        alias($._shift_right, ">>"),
        alias($._shift_right_assign, ">>="),
        alias($._greater_equal, ">="),
        greaterThan($),
        equals($),
        rangeDots($),
        colon($),
        slash($),
        pound($),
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
              simplePathKeyword($),
              seq(keyword($, "in"), alias($._visibility_path, $.simple_path)),
            ),
            ")",
          ),
        ),
      ),
    _visibility_path: ($) =>
      seq(simplePathKeyword($), repeat(seq("::", $._simple_path_segment))),
    module: ($) =>
      seq(
        optional(keyword($, "unsafe")),
        keyword($, "mod"),
        field("name", $._identifier),
        choice(";", itemBody($, $.item)),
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
        colon($),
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
        optional(initializer($)),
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
        optional(colon($)),
        optional($.where_clause),
        equals($),
        field("type", $._type),
        optional($.where_clause),
        ";",
      ),
    associated_type_declaration: ($) =>
      seq(
        $._type_alias_head,
        optional(colonBounds($)),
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
      return seq("<", leadingCommaList(life, commaList(other)), greaterThan($));
    },
    lifetime_param: ($) =>
      seq(
        field("name", $.lifetime_token),
        optional(colonBounds($, $.lifetime_bounds)),
      ),
    type_param: ($) =>
      seq(
        field("name", $._identifier),
        optional(colonBounds($)),
        optional(seq(equals($), field("default", $._type))),
      ),
    const_param: ($) =>
      seq(
        constantDeclaration($, $._identifier),
        optional(seq(equals($), field("default", $._const_argument))),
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
        seq($._lifetime, colonBounds($, $.lifetime_bounds)),
        seq($._type, colonBounds($)),
        prec.dynamic(1, seq($.for_lifetimes, $._type, colonBounds($))),
      ),
    lifetime_bounds: ($) => separated1("+", $._lifetime),
    bounds: ($) => separated1("+", $._bound),
    _bound: ($) => choice($._lifetime, $.trait_bound, $.use_bound),
    trait_bound: ($) => choice($._trait_bound, seq("(", $._trait_bound, ")")),
    _trait_bound: ($) => choice($.type_path, $._prefixed_trait_bound),
    use_bound: ($) =>
      seq(
        keyword($, "use"),
        "<",
        leadingCommaList(
          $._lifetime,
          commaList(choice($._identifier, keyword($, "Self"))),
        ),
        greaterThan($),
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
    type_path: ($) => segmentedPath($.type_path_segment),
    type_path_segment: ($) => $._type_path_segment,
    _type_path_segment: ($) =>
      seq(
        $._path_name,
        optional(seq(optional("::"), choice($.generic_args, $.type_path_fn))),
      ),
    _path_name: pathName,
    _function_type_result: ($) => seq("->", $._type_no_bounds),
    type_path_fn: ($) =>
      seq($._type_path_parameters, optional($._function_type_result)),
    _type_path_parameters: ($) => seq("(", commaList($._type), ")"),
    qualified_type_path: ($) => qualifiedPath($, $.type_path_segment),
    qualified_path_type: ($) =>
      seq(
        "<",
        field("type", $._type),
        optional(seq(keyword($, "as"), $.type_path)),
        greaterThan($),
      ),
    generic_args: ($) => {
      const bindings = commaList($.associated_type_binding);
      return seq(
        alias($._generic_args_start, "<"),
        leadingCommaList(
          $._lifetime,
          leadingCommaList($._type, choice($._generic_const_args, bindings)),
        ),
        greaterThan($),
      );
    },
    _generic_const_args: ($) =>
      seq(
        $._literal_or_block_const,
        optional(
          seq(
            ",",
            leadingCommaList(
              $._generic_const_arg,
              commaList($.associated_type_binding),
            ),
          ),
        ),
      ),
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
        choice(seq(equals($), $._type), colonBounds($)),
      ),
    reference_type: ($) =>
      seq($._reference_prefix, field("type", $._type_no_bounds)),
    _reference_prefix: ($) =>
      seq(
        "&",
        optional(field("lifetime", $._lifetime)),
        optional(keyword($, "mut")),
      ),
    raw_pointer_type: ($) =>
      seq("*", keyword($, "const", "mut"), field("type", $._type_no_bounds)),
    slice_type: ($) => seq("[", field("element", $._type), "]"),
    _array_length: ($) => choice($._expression, $._inferred_length),
    _inferred_length: ($) =>
      choice(
        $.underscore_expression,
        alias($._grouped_inferred_length, $.grouped_expression),
      ),
    _grouped_inferred_length: ($) => seq("(", $._inferred_length, ")"),
    array_type: ($) =>
      seq(
        "[",
        field("element", $._type),
        ";",
        field("length", $._array_length),
        "]",
      ),
    tuple_type: ($) =>
      seq("(", optional(seq($._type, ",", commaList($._type))), ")"),
    parenthesized_type: ($) => seq("(", $._type, ")"),
    never_type: ($) => bang($),
    inferred_type: ($) => keyword($, "_"),
    _dyn_one_bound: ($) =>
      prec.right(seq(keyword($, "dyn"), optional($.trait_bound))),
    _impl_one_bound: ($) =>
      prec.right(seq(keyword($, "impl"), optional($.trait_bound))),
    _bare_one_bound: ($) => alias($._prefixed_trait_bound, $.trait_bound),
    _prefixed_trait_bound: ($) =>
      seq(choice("?", $.for_lifetimes), $.type_path),
    impl_trait_type: ($) => seq(keyword($, "impl"), $.bounds),
    trait_object_type: ($) =>
      choice(
        seq(keyword($, "dyn"), $.bounds),
        $.use_bound,
        alias($._bounds_with_plus, $.bounds),
      ),
    _bounds_with_plus: ($) =>
      seq(repeat1(seq($._bound, "+")), optional($._bound)),
    bare_function_type: ($) =>
      seq(
        optional($.for_lifetimes),
        $._bare_function_intro,
        $._bare_function_parameters,
        optional($._function_type_result),
      ),
    _bare_function_intro: ($) =>
      seq(
        optional(keyword($, "unsafe")),
        optional($._extern_qualifier),
        keyword($, "fn"),
      ),
    _bare_function_parameters: ($) =>
      seq(
        "(",
        optional(
          commaListWithTail(
            $.bare_function_param,
            alias($._bare_variadic_param, $.bare_function_param),
          ),
        ),
        ")",
      ),
    bare_function_param: ($) =>
      seq(
        repeat($.outer_attribute),
        optional(seq(choice($._identifier, keyword($, "_")), colon($))),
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
      seq(declaration($, $.function_parameters), field("body", bodyBlock($))),
    _method_signature: ($) =>
      declaration($, alias($._method_parameters, $.function_parameters)),
    _trait_declaration_signature: ($) =>
      declaration(
        $,
        alias($._trait_declaration_parameters, $.function_parameters),
      ),
    _extern_fn_declaration: ($) =>
      declaration(
        $,
        alias($._external_parameters, $.function_parameters),
        keyword($, "fn"),
      ),
    _qualified_fn: ($) =>
      seq(
        optional(keyword($, "const")),
        optional(keyword($, "async")),
        optional(itemSafety($)),
        optional($._extern_qualifier),
        keyword($, "fn"),
      ),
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
        optional(seq(field("pattern", $._declaration_pattern), colon($))),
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
          colon($),
          field("type", $._type),
        ),
      ),
    constant_item: ($) =>
      constantDefinition(
        $,
        constantDeclaration($, choice($._identifier, keyword($, "_"))),
      ),
    _const_declaration: ($) => constantDeclaration($, $._identifier),
    static_item: ($) => constantDefinition($, $._static_declaration),
    _static_declaration: ($) =>
      seq(
        optional(itemSafety($)),
        keyword($, "static"),
        optional(keyword($, "mut")),
        field("name", $._identifier),
        colon($),
        field("type", $._type),
      ),
    trait_item: ($) =>
      seq(
        optional(keyword($, "unsafe")),
        keyword($, "trait"),
        field("name", $._identifier),
        optional($.generic_params),
        optional(colonBounds($)),
        optional($.where_clause),
        itemBody($, $.associated_item),
      ),
    inherent_impl: ($) =>
      seq(
        keyword($, "impl"),
        optional(prec.dynamic(1, $.generic_params)),
        field("type", $._type),
        implBody($, $._inherent_item),
      ),
    trait_impl: ($) =>
      seq(
        optional(keyword($, "unsafe")),
        keyword($, "impl"),
        optional($.generic_params),
        optional(bang($)),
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
      seq($._const_declaration, optional(initializer($)), ";"),
    extern_block: ($) =>
      seq(
        optional(keyword($, "unsafe")),
        $._extern_qualifier,
        itemBody($, $.external_item),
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
        delimited($, $._macro_rules, ";"),
      ),
    _macro_rules: ($) =>
      seq($.macro_rule, repeat(seq(";", $.macro_rule)), optional(";")),
    macro_rule: ($) =>
      seq(
        field("matcher", $.macro_matcher),
        fatArrow($),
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
        colon($),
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
    _range_operand_head: rangeDots,
    ...rangeRules("value"),
    ...rangeRules("condition"),
    _expression_with_block: ($) =>
      choice(
        $.block_expression,
        $.const_block_expression,
        $.unsafe_block_expression,
        $.if_expression,
        $.loop_expression,
        $.match_expression,
      ),
    _value_block: ($) =>
      seq($._expression_with_block, optional($._arm_continue)),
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
        alias($._path_call, $.call_expression),
        $.grouped_expression,
        $.tuple_expression,
        $.array_expression,
        $.break_expression,
        $.return_expression,
        $.continue_expression,
        $.macro_invocation,
        $.async_block_expression,
      ),
    literal_expression: ($) => choice($._literal, keyword($, "true", "false")),
    _expression_path: ($) =>
      choice($.path_in_expression, $.qualified_path_in_expression),
    path_expression: ($) => $._expression_path,
    path_in_expression: ($) => segmentedPath($.path_expr_segment),
    path_expr_segment: ($) => pathSegment($, $._path_name),
    _method_segment: ($) => prec(16, pathSegment($, pathName($))),
    qualified_path_in_expression: ($) => qualifiedPath($, $.path_expr_segment),
    grouped_expression: ($) => seq("(", $._expression, ")"),
    tuple_expression: ($) =>
      seq("(", optional(seq($._element_commas, optional($._element))), ")"),
    array_expression: ($) =>
      seq(
        "[",
        choice(
          optional($._elements),
          seq(
            field("value", elementValue($)),
            ";",
            field("length", $._array_length),
          ),
        ),
        "]",
      ),
    _path_call: ($) => prec(15, pathCall($, $.call_arguments)),
    call_arguments: ($) => seq("(", optional($._elements), ")"),
    _element_commas: ($) => repeat1(seq($._element, ",")),
    _elements: ($) =>
      choice($._element, seq($._element_commas, optional($._element))),
    struct_expression: ($) =>
      prec(
        1,
        bracedStruct(
          $,
          optional($._struct_field_commas),
          optional(choice($.struct_expr_field, $.struct_base)),
        ),
      ),
    _struct_field_commas: ($) => repeat1(seq($.struct_expr_field, ",")),
    struct_base: ($) => seq(rangeDots($), $._expression),
    struct_expr_field: ($) =>
      seq(
        repeat($.outer_attribute),
        choice(field("name", $._identifier), namedFieldValue($, $._expression)),
      ),
    // Share the ordinary list prefix until the first assignee-only element.
    _non_struct_assignee: ($) =>
      choice(
        $.underscore_expression,
        alias($._assignee_group, $.grouped_expression),
        alias($._assignee_tuple, $.tuple_expression),
        alias($._assignee_array, $.array_expression),
        alias($._assignee_call, $.call_expression),
      ),
    _nested_assignee: ($) =>
      choice(
        $._non_struct_assignee,
        alias($._assignee_struct, $.struct_expression),
      ),
    _assignee_element: ($) =>
      choice(
        $._nested_assignee,
        alias($._attributed_assignee, $.attributed_expression),
      ),
    _attributed_assignee: ($) =>
      seq(repeat1($.outer_attribute), $._nested_assignee),
    _assignee_group: ($) => seq("(", $._nested_assignee, ")"),
    _assignee_tuple: ($) =>
      seq(
        "(",
        choice(
          seq(
            $._assignee_element,
            ",",
            commaList(choice($._element, $._assignee_element)),
          ),
          seq($._element_commas, $._assignee_tail),
        ),
        ")",
      ),
    _assignee_elements: ($) =>
      seq(optional($._element_commas), $._assignee_tail),
    _assignee_tail: ($) =>
      seq(
        $._assignee_element,
        repeat(seq(",", choice($._element, $._assignee_element))),
        optional(","),
      ),
    _assignee_array: ($) => seq("[", $._assignee_elements, "]"),
    _assignee_call: ($) =>
      pathCall($, alias($._assignee_arguments, $.call_arguments)),
    _assignee_arguments: ($) => seq("(", $._assignee_elements, ")"),
    _assignee_struct: ($) => {
      const assignee = alias($._assignee_field, $.struct_expr_field);
      return bracedStruct(
        $,
        optional($._struct_field_commas),
        commaListWithTail(
          choice($.struct_expr_field, assignee),
          $.struct_base,
          assignee,
        ),
      );
    },
    _assignee_field: ($) =>
      seq(repeat($.outer_attribute), namedFieldValue($, $._nested_assignee)),
    underscore_expression: ($) => keyword($, "_"),
    _borrow_qualifier: ($) =>
      choice(
        keyword($, "mut"),
        seq(keyword($, "raw"), keyword($, "const", "mut")),
      ),
    _closure_head: ($) =>
      seq(
        optional(keyword($, "async")),
        optional(keyword($, "move")),
        choice("||", seq("|", commaList($.closure_param), "|")),
      ),
    _condition_closure: ($) =>
      closure($, field("body", $._condition_expression)),
    _condition_break: ($) =>
      choice(
        alias($._break_before_body, "break"),
        seq(
          keyword($, "break"),
          alias($._break_label_before_body, $.lifetime_token),
        ),
      ),
    _return_operand_head: () => "return",
    return_expression: ($) => prec.right(jumpHead($, "return")),
    _return_value: ($) => jumpValue($, "return", $._return_operand_head),
    _break_operand_head: () => "break",
    break_expression: ($) =>
      prec.right(seq(jumpHead($, "break"), optional($.lifetime_token))),
    _break_value: ($) =>
      jumpValue($, "break", $._break_operand_head, optional($.lifetime_token)),
    _typed_closure: ($) =>
      closure(
        $,
        seq(
          "->",
          field("return_type", $._type_no_bounds),
          field("body", $.block_expression),
        ),
      ),
    continue_expression: ($) =>
      seq(keyword($, "continue"), optional($.lifetime_token)),
    closure_expression: ($) => closure($, field("body", $._expression)),
    closure_param: ($) =>
      seq(
        repeat($.outer_attribute),
        field("pattern", $._pattern_no_alt),
        optional(seq(colon($), field("type", $._type))),
      ),
    _attributed_block: ($) =>
      seq(
        repeat1($.outer_attribute),
        choice($._expression_with_block, $._inner_attributed_block),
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
        optional(seq(colon($), field("type", $._type))),
        optional(
          seq(
            equals($),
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
              choice(keyword($, "else"), alias($._let_else, "else")),
              field("alternative", choice($.block_expression, $.if_expression)),
            ),
          ),
        ),
      ),
    conditions: ($) => choice($._condition_expression, $.let_chain),
    let_chain: ($) => letChain($._condition_chain_operand, $.let_condition),
    let_condition: ($) => letCondition($, $._condition_chain_operand),
    match_conditions: ($) => choice($._expression, $.match_guard_chain),
    match_guard_chain: ($) =>
      letChain($._value_chain_operand, $.match_guard_condition),
    match_guard_condition: ($) => letCondition($, $._value_chain_operand),
    loop_expression: ($) =>
      choice(
        seq(optional($.loop_label), $._unlabeled_loop),
        seq($.loop_label, $.block_expression),
      ),
    _unlabeled_loop: ($) =>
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
    loop_label: ($) => seq($.lifetime_token, colon($)),
    match_expression: ($) => matchExpression($),
    match_arm: ($) =>
      seq(
        $._match_arm_head,
        choice(
          seq(field("value", $._expression), ","),
          seq(field("value", $._expression_with_block), $._arm_end),
        ),
      ),
    last_match_arm: ($) =>
      seq($._match_arm_head, field("value", $._expression)),
    _match_arm_head: ($) =>
      seq(
        repeat($.outer_attribute),
        field("pattern", $.pattern),
        optional(seq(keyword($, "if"), field("guard", $.match_conditions))),
        fatArrow($),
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
    rest_pattern: rangeDots,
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
        optional(prec.dynamic(1, keyword($, "mut"))),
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
      bracedStruct(
        $,
        optional(
          choice(
            $.rest_pattern,
            commaListWithTail($.struct_pattern_field, $.rest_pattern),
          ),
        ),
      ),
    struct_pattern_field: ($) =>
      seq(
        repeat($.outer_attribute),
        choice(
          seq(
            field("name", structFieldName($)),
            colon($),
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
      seq($._range_pattern_bound, rangeOperator($), $._range_pattern_bound),
    _open_range_pattern: ($) =>
      choice(
        seq($._range_pattern_bound, rangeDots($)),
        seq(rangeOperator($), $._range_pattern_bound),
      ),
    _obsolete_range_pattern: ($) =>
      seq($._range_pattern_bound, "...", $._range_pattern_bound),
    _range_pattern_bound: ($) => choice($.literal_pattern, $._expression_path),
  },
});
