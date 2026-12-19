import tokens from "./src/tokens.json" with { type: "json" };
import {
  identifierContinue,
  identifierStart,
  patternWhiteSpace,
} from "./unicode/characters.js";
import { characterClass } from "./unicode/ranges.js";

const keyword = ($, ...words) =>
  seq(words.length === 1 ? words[0] : choice(...words), $._word_end);
const rangeDots = ($) => seq("..", $._range_dots_end);
const colon = ($) => alias($._colon, ":");
const bang = ($) => alias($._bang, "!");
const slash = ($) => alias($._slash, "/");
const pound = ($) => alias($._pound, "#");
const greaterThan = ($) => alias($._greater_than, ">");
const oneBound = ($, word) =>
  prec.right(
    seq(keyword($, word), optional(seq($.trait_bound, $._type_bound_end))),
  );
const equals = ($) => alias($._equals, "=");
const rangeOperator = ($) => choice(rangeDots($), "..=");
const patternRangeOperator = choice("..", "..=");
const separated1 = (separator, rule) =>
  seq(rule, repeat(seq(separator, rule)), optional(separator));
const commaList = (rule) => optional(separated1(",", rule));
const commaListWithTail = (rule, tail, first = rule) =>
  seq(first, repeat(seq(",", rule)), optional(seq(",", optional(tail))));
const leadingCommaList = (first, later) =>
  seq(repeat(seq(first, ",")), choice(first, later));

function pathOf(segment, lone = segment) {
  const next = seq("::", segment);
  return choice(
    lone,
    seq("::", segment, repeat(next)),
    seq(segment, repeat1(next)),
  );
}
const pathSegment = ($, name) =>
  choice(name, alias($._simple_path_segment, name));
const qualifiedPath = ($, name) =>
  seq($.qualified_path_type, repeat1(seq("::", pathSegment($, name))));
const pathName = ($) =>
  choice($._identifier, keyword($, "self", "Self", "super", "crate"));
const simplePathKeyword = ($) => keyword($, "crate", "self", "super");
const pathCall = ($, args) => seq(field("function", $.path_expression), args);
const structWithFields = ($, members, path = $.path_in_expression) =>
  seq(field("path", path), members);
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

const functionItem = ($, parameters) =>
  seq($._function_head, parameters, $._function_tail);

function functionParameters($, kind, parameter = kind) {
  const receiver = alias($.receiver_param, kind);
  return seq(
    "(",
    choice(receiver, seq(optional(seq(receiver, ",")), commaList(parameter))),
    ")",
  );
}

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
const repetition = ($, body) =>
  seq(
    "$",
    alias($._repetition_open, "("),
    body,
    ")",
    choice(
      field("operator", "?"),
      seq(
        optional(field("separator", $._macro_separator)),
        field("operator", choice("*", "+")),
      ),
    ),
  );

function treeContents($, parent = "", enclosing = false) {
  const atom = choice($._macro_token, "$");
  const child = alias($._nested_tree, $.delim_token_tree);
  if (!parent) return repeat(choice(atom, child));
  const outer = alias($[`_enclosing_${parent}_tree`], $.delim_token_tree);
  return repeat(
    choice(
      atom,
      seq($[`_nested_in_${parent}`], child),
      enclosing ? outer : seq($._enclosing_tree_start, outer),
    ),
  );
}

function parentTree($, parent, enclosing = false) {
  const body = treeContents($, parent, enclosing);
  if (parent === "paren") return seq("(", body, ")");
  if (parent === "bracket") return seq("[", body, "]");
  return seq("{", body, $._close_brace);
}

const transcriberContents = ($) =>
  seq(repeat($._transcriber_token), optional("$"));

const invocationPath = ($) =>
  choice(
    alias($._simple_path_segment, $.simple_path),
    alias($.macro_path, $.simple_path),
  );
function invocation($, path, form) {
  const tree = (body) => field("tree", alias(body, $.delim_token_tree));
  const parens = tree($._paren_or_bracket_tree);
  const brace = tree($._brace_tree);
  const statement = form === "statement";
  return seq(
    field("path", path),
    "!",
    choice(
      form === "expression" ? parens : seq(parens, ";"),
      statement
        ? prec.right(1, seq(brace, optional($._macro_item_end), optional(";")))
        : form === "item"
          ? brace
          : seq(brace, optional($._macro_value_end)),
    ),
  );
}

const genericSegment = ($) =>
  choice($._simple_path_segment, keyword($, "Self"));
const typeBindings = ($) => commaList($.associated_type_binding);
const pathSegmentArguments = ($, args = $._path_generic_args) =>
  seq("::", choice(args, $.type_path_fn));
const innerBlock = ($) => alias($.block_with_inner, $.block_expression);
const bodyBlock = ($) => choice($.block_expression, innerBlock($));
const asyncBlock = ($, body) =>
  seq(keyword($, "async"), optional(keyword($, "move")), body);
const matchExpression = ($, body) =>
  seq(keyword($, "match"), field("value", $._condition_expression), body);
const matchBody = ($, ...attributes) =>
  seq(
    "{",
    ...attributes,
    repeat($.match_arm),
    optional(alias($.last_match_arm, $.match_arm)),
    $._close_brace,
  );

const comparisonOperator = ($) =>
  choice(
    "==",
    "!=",
    alias($._less_than, "<"),
    greaterThan($),
    "<=",
    alias($._greater_equal, ">="),
  );
const compoundOperator = ($) =>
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
  );
// The unreachable sentinel keeps these operators out of let operands.
const letOperand = ($, context, wrap = (operand) => operand) =>
  choice(
    wrap($[`_${context}_let_operand`]),
    prec(
      20,
      seq(
        wrap($[`_${context}_comparable`]),
        choice(equals($), compoundOperator($), "||"),
        $._error_sentinel,
      ),
    ),
  );
const letChain = ($, context, binding) =>
  seq(
    repeat(seq($[`_${context}_chain_operand`], "&&")),
    binding,
    repeat(seq("&&", choice(binding, letOperand($, context)))),
  );
const letCondition = ($, context) =>
  seq(
    repeat($.outer_attribute),
    keyword($, "let"),
    field("pattern", $.pattern),
    equals($),
    letOperand($, context, (operand) => field("value", operand)),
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
const implHead = ($) =>
  choice(
    seq(keyword($, "impl"), $.generic_params),
    seq("impl", $._non_generic_head),
  );
const implBody = ($, body) => seq(optional($.where_clause), body);

const itemInvocation = ($) => alias($.item_invocation, $.macro_invocation_semi);
const rustItem = ($, ...invocations) =>
  seq(
    repeat($.outer_attribute),
    choice(
      ...invocations,
      $.macro_rules_definition,
      seq(optional($.visibility), $._declaration),
    ),
  );
const associatedItem = ($, member) =>
  seq(
    repeat($.outer_attribute),
    choice(itemInvocation($), seq(optional($.visibility), member)),
  );

const closure = ($, body) => prec.right(seq($._closure_head, body));

const jumpValue = ($, word, value) =>
  prec.right(
    seq(
      word,
      choice($._word_end, $._jump_angle_end),
      ...(word === "break" ? [optional($.lifetime_token)] : []),
      field("value", value),
    ),
  );

const rangeForm = (name) => ($) => alias($[name], $.range_expression);

function operators(context) {
  // After a statement-leading macro, rustc parses the first range with
  // a value endpoint, then resumes ordinary statement operators once.
  const restricted = context === "condition";
  const macro = context === "macro";
  const resumed = context === "after_macro_range";
  const macroStart = macro || resumed;
  const statement = context === "statement" || macroStart;
  const rangeContext = macro ? "value" : resumed ? "statement" : context;
  const rules = {};
  const postfix = ($) => $[`_${context}_postfix`];
  const strong = ($) => $[`_${context}_strong`];
  const comparable = ($) => $[`_${context}_comparable`];
  const boolean = ($) => $[`_${context}_boolean`];
  const ranged = ($) => $[`_${context}_ranged`];
  const expr = ($) => (restricted ? $._condition_expression : $._expression);
  const inner = restricted ? "condition" : "value";
  const prefixRange = ($) => $[`_${inner}_prefix_range`];
  const rightStrong = ($) =>
    choice($[`_${inner}_strong`], prefixRange($), $[`_${inner}_ended`]);
  const endlessRight = (side) => ($) =>
    choice(
      $[`_${side}_strong`],
      rangeForm(`${side}_endless_operand_range`)($),
      ...(side === "statement" ? [$._expression_with_block] : []),
    );
  const endedRight = (side) => ($) =>
    choice(rangeForm(`${side}_ended_operand_range`)($), $[`_${side}_ended`]);
  const rightBoolean = ($) => choice($[`_${inner}_boolean`], prefixRange($));
  const blocks = ($) => (statement ? [] : [$._expression_with_block]);
  function form(name, body, qualifier = "") {
    const key = `${context}_${qualifier}${name}`;
    rules[key] = body;
    return ($) => alias($[key], $[name]);
  }
  const openRight =
    (level, range = `_${inner}_open_range_tail`, side = inner) =>
    ($) =>
      choice($[`_${side}_open_${level}`], rangeForm(range)($));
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
  const withRangeRight = (name, production, side = inner) => ({
    ...withOpenRight(
      name,
      production,
      endlessRight(side),
      openRight("strong", `${side}_open_operand_range`, side),
    ),
    ended: form(name, ($) => production($, endedRight(side)), "ended_"),
  });
  const unary = (name, production) => withRangeRight(name, production, context);
  const binary = ($, left, op, right = rightStrong) =>
    seq(
      field("left", left($)),
      field("operator", op),
      field("right", right($)),
    );
  if (!resumed) {
    const receiver = ($, ...extra) =>
      macro
        ? postfix($)
        : choice(
            postfix($),
            $._expression_with_block,
            $[`_${inner}_postfix_owner`],
            $[`_${inner}_ended_owner`],
            ...extra,
          );
    const callable = ($) =>
      choice(...postfixForms.map((f) => f($)), ...primary($));
    const primary = ($) => {
      if (macro) return [prec(1, $.macro_invocation)];
      return [
        $._primary,
        alias($.typed_closure, $.closure_expression),
        restricted
          ? alias($.condition_break, $.break_expression)
          : $.struct_expression,
      ];
    };
    const postfixForms = [
      form("try_propagation_expression", ($) =>
        prec.left(15, seq(field("value", receiver($)), "?")),
      ),
      form("call_expression", ($) =>
        prec.left(
          15,
          seq(
            field("function", choice(callable($), ...blocks($))),
            $.call_arguments,
          ),
        ),
      ),
      form("method_call_expression", ($) =>
        prec.left(
          16,
          seq(
            field("receiver", receiver($, $._inner_attributed_expression)),
            ".",
            field("method", alias($.method_segment, $.path_expr_segment)),
            $.call_arguments,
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
            field("value", choice(postfix($), ...blocks($))),
            $._index_operand,
          ),
        ),
      ),
      form("await_expression", ($) =>
        prec.left(
          15,
          seq(field("value", receiver($)), ".", keyword($, "await")),
        ),
      ),
    ];
    rules[`_${context}_postfix`] = ($) =>
      choice(
        callable($),
        ...(macro
          ? []
          : [
              restricted
                ? $.path_expression
                : alias($.value_path_expression, $.path_expression),
              $[`_${inner}_endless_owner`],
            ]),
      );
  }
  const unaryForms = macroStart
    ? []
    : [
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
  const arithmeticOperand = ($) =>
    choice(strong($), completedComparison.endless($));
  const cast = form("type_cast_expression", ($) =>
    prec.right(
      12,
      seq(
        field("value", arithmeticOperand($)),
        keyword($, "as"),
        field("type", $._type_no_bounds),
        // Reject a postfix immediately after a cast, even inside a closure or jump.
        optional(seq(choice(".", "?"), $._error_sentinel)),
      ),
    ),
  );
  const arithmetic = withRangeRight(
    "arithmetic_or_logical_expression",
    ($, right) =>
      choice(
        prec.left(
          11,
          binary($, arithmeticOperand, choice("*", "%", slash($)), right),
        ),
        prec.left(10, binary($, arithmeticOperand, choice("+", "-"), right)),
        prec.left(
          9,
          binary(
            $,
            arithmeticOperand,
            choice("<<", alias($._shift_right, ">>")),
            right,
          ),
        ),
        prec.left(8, binary($, arithmeticOperand, "&", right)),
        prec.left(7, binary($, arithmeticOperand, "^", right)),
        prec.left(6, binary($, arithmeticOperand, "|", right)),
      ),
  );
  rules[`_${context}_strong`] = ($) =>
    choice(
      $[`_${context}_endless_assignment`],
      ...unaryForms.map((f) => f.closed($)),
      cast($),
      arithmetic.closed($),
      resumed ? rangeForm("macro_endless_range_expression")($) : postfix($),
      ...blocks($),
    );
  rules[`_${context}_ended`] = ($) =>
    choice(
      $[`_${context}_ended_assignment`],
      ...unaryForms.map((f) => f.ended($)),
      ...(macroStart ? [] : [$[`_${inner}_ended_owner`]]),
      ...(resumed ? [rangeForm("macro_ended_range_expression")($)] : []),
      arithmetic.ended($),
    );
  if (!restricted && !macroStart) {
    rules[`_${context}_attributable`] = ($) =>
      choice(
        ...unaryForms.map((f) => f.closed($)),
        postfix($),
        ...unaryForms.map((f) => f.ended($)),
        ...unaryForms.map((f) => f.open($)),
        $._value_open_primary,
      );
  }
  if (!statement)
    rules[`_${context}_open_primary`] = ($) =>
      choice(
        restricted
          ? alias($.condition_closure, $.closure_expression)
          : $.closure_expression,
        alias($.return_value, $.return_expression),
        alias($.break_value, $.break_expression),
      );
  rules[`_${context}_open_strong`] = ($) =>
    choice(
      ...(macroStart ? [] : [$[`_${inner}_open_primary`]]),
      ...unaryForms.map((f) => f.open($)),
      arithmetic.open($),
    );

  const comparison = ($, right) =>
    prec.left(5, binary($, strong, comparisonOperator($), right));
  if (!statement) rules[`_${context}_compared`] = ($) => prec(20, strong($));
  const compare = withOpenRight("comparison_expression", comparison, ($) =>
    choice($[`_${inner}_strong`], $[`_${inner}_ended`]),
  );
  const comparisonChain = form(
    "comparison_expression",
    ($) =>
      seq(
        comparison($, ($) => $[`_${inner}_compared`]),
        comparisonOperator($),
        $._error_sentinel,
      ),
    "chained_",
  );
  rules[`_${context}_comparable`] = ($) =>
    choice(
      strong($),
      compare.closed($),
      comparisonChain($),
      completedComparison.endless($),
      completedComparison.ended($),
      $[`_${context}_ended`],
    );
  rules[`_${context}_open_comparable`] = ($) =>
    choice($[`_${context}_open_strong`], compare.open($));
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
  rules[`_${context}_boolean`] = ($) => choice(comparable($), logic.closed($));
  if (!macroStart) rules[`_${context}_unassigned`] = ($) => prec(1, boolean($));
  if (!statement) {
    const chainOperand = (operand) => ($) =>
      choice(
        operand($),
        prefixRange($),
        $[`_${context}_open_comparable`],
        rangeForm(`_${inner}_open_range_tail`)($),
      );
    rules[`_${context}_chain_operand`] = chainOperand(comparable);
    rules[`_${context}_let_operand`] = chainOperand(($) =>
      prec(20, comparable($)),
    );
  }
  rules[`_${context}_open_boolean`] = ($) =>
    choice($[`_${context}_open_comparable`], logic.open($));
  const startedRange = (end) =>
    form(
      "range_expression",
      ($) =>
        prec.right(
          2,
          seq(
            field("start", boolean($)),
            $[`_${rangeContext}_${end}_range_tail`],
          ),
        ),
      `${end}_`,
    );
  const ranges = [startedRange("endless"), startedRange("ended")];
  const range = ($) => choice(...ranges.map((f) => f($)));
  rules[`_${context}_ranged`] = ($) =>
    prec(
      -1,
      choice(
        boolean($),
        ...(macroStart ? [] : [$[`_${context}_prefix_range`]]),
        range($),
      ),
    );
  const assignee = ($) =>
    macroStart
      ? boolean($)
      : choice(
          boolean($),
          restricted ? $._non_struct_assignee : $._nested_assignee,
        );
  const assignments = (right, qualifier) => {
    const assignment = (name, left, operator) =>
      form(
        name,
        ($) => prec.right(binary($, left, operator($), right)),
        qualifier,
      );
    const plain = assignment("assignment_expression", assignee, equals);
    const compound = assignment(
      "compound_assignment_expression",
      boolean,
      compoundOperator,
    );
    return ($) => choice(plain($), compound($));
  };
  const assign = assignments(expr);
  function owner(end, value) {
    if (context === "value") {
      rules[`${end}_return`] = ($) => jumpValue($, "return", value($));
      rules[`${end}_break`] = ($) => jumpValue($, "break", value($));
    }
    rules[`${context}_${end}_closure`] = ($) =>
      closure($, field("body", value($)));
    rules[`_${context}_${end}_owner`] = ($) =>
      choice(
        alias($[`${end}_return`], $.return_expression),
        alias($[`${end}_break`], $.break_expression),
        alias($[`${context}_${end}_closure`], $.closure_expression),
      );
  }
  const completed = (end) => {
    const value = ($) =>
      choice(
        rangeForm(`_${inner}_${end}_range_tail`)($),
        rangeForm(`${inner}_${end}_range_expression`)($),
      );
    rules[`_${context}_${end}_assignment`] = assignments(value, `${end}_`);
    if (!statement) owner(end, value);
    return form(
      "comparison_expression",
      ($) => comparison($, rangeForm(`_${inner}_${end}_range_tail`)),
      `${end}_`,
    );
  };
  if (!statement) {
    // A nested operand ending in `..` can leave `.` or `?` for the nearest owner.
    const body = ($) => $[`_${context}_postfix_value`];
    const assignment = assignments(body, "postfix_");
    rules[`_${context}_postfix_value`] = ($) =>
      choice(boolean($), assignment($));
    owner("postfix", body);
  }
  const completedComparison = {
    endless: completed("endless"),
    ended: completed("ended"),
  };

  rules[context === "value" ? "_expression" : `_${context}_expression`] = ($) =>
    choice(ranged($), assign($), $[`_${context}_open_expression`]);
  rules[`_${context}_open_expression`] = ($) =>
    choice(
      $[`_${context}_open_boolean`],
      rangeForm(`${context}_open_range`)($),
      ...(macroStart ? [] : [rangeForm(`_${context}_open_range_tail`)($)]),
    );
  rules[`${context}_open_range`] = ($) =>
    prec.right(
      2,
      seq(field("start", boolean($)), $[`_${rangeContext}_open_range_tail`]),
    );
  return rules;
}

const endedRange = ($, context, start, end) =>
  prec(
    2,
    seq(
      start,
      choice(
        end,
        seq(
          field("end", $[`_${context}_unassigned`]),
          choice(equals($), compoundOperator($)),
          $._error_sentinel,
        ),
        $._misplaced_underscore,
      ),
    ),
  );

function rangeRules(context) {
  const condition = context === "condition";
  const rangeEnd = (...ends) => prec.dynamic(1, field("end", choice(...ends)));
  const blocks = ($) =>
    context === "statement" ? [$._expression_with_block] : [];
  const endStart = ($) =>
    condition ? $._range_end_start : $._value_range_end_start;
  const bare = ($) => (condition ? [rangeDots($)] : []);
  const operandOperator = ($) =>
    choice(
      seq(
        rangeOperator($),
        condition ? $._range_end_start : optional($._range_end_start),
      ),
      seq(rangeDots($), $._range_angle_end),
    );
  return {
    [`_${context}_prefix_range`]: ($) =>
      prec(
        -1,
        choice(
          rangeForm(`_${context}_endless_range_tail`)($),
          rangeForm(`_${context}_ended_range_tail`)($),
        ),
      ),
    [`_${context}_endless_range_tail`]: ($) =>
      choice(
        seq(
          rangeDots($),
          condition
            ? choice($._condition_body_start, $._full_range_end)
            : $._full_range_end,
        ),
        prec(
          2,
          seq(
            rangeOperator($),
            endStart($),
            rangeEnd(
              rangeForm(`_${context}_endless_range_tail`)($),
              ...blocks($),
            ),
          ),
        ),
      ),
    [`_${context}_ended_range_tail`]: ($) =>
      endedRange(
        $,
        context,
        seq(rangeOperator($), endStart($)),
        rangeEnd(
          $[`_${context}_boolean`],
          rangeForm(`_${context}_ended_range_tail`)($),
        ),
      ),
    [`_${context}_open_range_tail`]: ($) =>
      seq(
        rangeOperator($),
        endStart($),
        field(
          "end",
          choice(
            $[`_${context}_open_boolean`],
            rangeForm(`_${context}_open_range_tail`)($),
          ),
        ),
      ),
    [`${context}_endless_operand_range`]: ($) =>
      choice(
        ...bare($),
        seq(rangeDots($), $._range_end_start),
        seq(
          rangeOperator($),
          $._range_end_start,
          rangeEnd(rangeForm(`${context}_endless_operand_range`)($)),
        ),
        ...blocks($).map((block) =>
          seq(rangeOperator($), optional($._range_end_start), rangeEnd(block)),
        ),
      ),
    [`${context}_ended_operand_range`]: ($) =>
      endedRange(
        $,
        context,
        operandOperator($),
        rangeEnd(
          $[`_${context}_boolean`],
          rangeForm(`${context}_ended_operand_range`)($),
        ),
      ),
    [`${context}_open_operand_range`]: ($) =>
      seq(
        operandOperator($),
        field(
          "end",
          choice(
            $[`_${context}_open_boolean`],
            rangeForm(`${context}_open_operand_range`)($),
          ),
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
const subpattern = (pattern) => seq("@", field("pattern", pattern));
const bindingMode = ($) =>
  choice(
    seq(keyword($, "ref"), optional(keyword($, "mut"))),
    keyword($, "mut"),
  );
const binding = ($, pattern) =>
  choice(
    prec(1, seq(field("name", $._identifier), optional(subpattern(pattern)))),
    prec(
      -1,
      seq(
        bindingMode($),
        field("name", $._identifier),
        optional(subpattern(pattern)),
      ),
    ),
  );
const ranges = ($) =>
  choice(
    $.range_pattern,
    alias($.open_range_pattern, $.range_pattern),
    alias($.obsolete_range_pattern, $.range_pattern),
  );

const whiteSpace = new RegExp(characterClass(patternWhiteSpace), "u");
function lifetime($, start) {
  return seq(
    alias(start, "'"),
    optional(token.immediate("r#")),
    $.identifier_text,
  );
}

const wordPattern = new RegExp(
  `${characterClass(identifierStart)}${characterClass(identifierContinue)}*`,
  "u",
);

const literalEnd = ($) => choice($._literal_end, $.literal_suffix);
const integerSuffix = ($) => alias($._integer_suffix, $.literal_suffix);
const floatSuffix = ($) => alias($._float_suffix, $.literal_suffix);

function digitRun($, name, first, rest = $._decimal_digits) {
  const run = (digits) => field(name, alias(digits, $.number_digits));
  const separator = alias($._digit_separator, "_");
  return seq(
    first ? run(first) : seq(repeat(separator), run(rest)),
    repeat(choice(separator, run(rest))),
  );
}

function integerLiteral($, decimalEnd, basedEnd = decimalEnd) {
  return choice(
    seq($._decimal_integer, decimalEnd),
    seq($._based_integer, basedEnd),
  );
}

function floatBody($) {
  return seq(
    digitRun($, "integer", $._float_digits),
    choice(
      seq(
        $.decimal_point,
        optional(
          seq(
            digitRun($, "fraction", $._decimal_digits),
            optional($._exponent),
          ),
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
    repeat(
      seq(
        alias($._escape_separator, "_"),
        optional(alias($._unicode_escape_digits, $.escape_digits)),
      ),
    ),
    alias($._escape_close_brace, "}"),
  );
  return seq(
    field("prefix", alias($[`_${mode}_escape_prefix`], $.escape_prefix)),
    mode === "byte" ? hex : choice(hex, unicode),
  );
}

function characterLiteral($, stem) {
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
    literalEnd($),
  );
}

function stringBody($, stem) {
  const start = $[`_${stem}_start`];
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
}

const stringLiteral = (stem) => ($) => seq(stringBody($, stem), literalEnd($));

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
  "..",
  "/=",
  "::",
  "<-",
  "<<",
  "<=",
  "==",
  "=>",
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
  inline: ($) => [
    $._expression_path,
    $._range_pattern_bound,
    $._range_pattern_end,
  ],
  conflicts: ($) => [
    [$._identifier, $.macro_rules_definition],
    [$.simple_path],
    [$.type_path],
    [$._type_path_segment],
    [$.type_path, $._type_path_segment],
    [$.qualified_type_path],
    [$._type_path_segment, $.qualified_type_path],
    [$.path_expr_segment],
    [$.path_in_expression, $.path_expr_segment],
    [$.path_in_expression, $.path_expr_segment, $.parameter_path],
    [$.path_expr_segment, $.qualified_path_in_expression],
    [$.bare_function_type],
    [$._trait_bound, $._type_no_bounds],
    [$._trait_bound, $.bare_one_bound],
    [$._type_no_bounds, $._prefixed_trait_bound],
    [$.bounds_with_plus, $._prefixed_trait_bound],
    [$._inferred_length, $._non_struct_assignee],
    [$._value_boolean, $._value_chain_operand],
    [$._condition_boolean, $._condition_chain_operand],
  ],
  reserved: { global: () => tokens.keywords },
  externals: ($) => tokens.externals.map(({ name }) => $[name]),
  extras: ($) => [whiteSpace, $.line_comment, $.block_comment],

  // Hidden rules pass their fields to the parent, even under aliases.
  rules: {
    crate: ($) =>
      seq(
        choice($._file_start, $.shebang),
        repeat($.inner_attribute),
        repeat($.item),
      ),
    shebang: ($) =>
      seq(
        $._shebang_start,
        alias($._shebang_line, "#!"),
        optional(alias($._line_text, $.comment_text)),
        choice($._line_end, alias($._comment_newline, $.comment_newline)),
      ),
    line_comment: ($) =>
      seq(
        alias($._line_comment_start, "//"),
        optional(alias($._line_text, $.comment_text)),
        $._line_end,
      ),
    inner_line_doc: ($) =>
      seq(alias($._inner_line_doc_start, "//!"), $._line_doc_body),
    outer_line_doc: ($) =>
      seq(alias($._outer_line_doc_start, "///"), $._line_doc_body),
    _line_doc_body: ($) =>
      seq(
        optional(alias($._line_text, $.doc_text)),
        choice($._line_end, alias($._comment_newline, $.doc_newline)),
      ),
    block_comment: ($) =>
      seq(alias($._block_comment_start, "/*"), $._block_body),
    nested_block_comment: ($) =>
      seq(alias($._nested_block_start, "/*"), $._block_body),
    _block_body: ($) =>
      seq(
        repeat(
          choice(alias($._block_text, $.comment_text), $.nested_block_comment),
        ),
        alias($._block_end, "*/"),
      ),
    inner_block_doc: ($) =>
      seq(alias($._inner_block_doc_start, "/*!"), $._block_doc_body),
    outer_block_doc: ($) =>
      seq(alias($._outer_block_doc_start, "/**"), $._block_doc_body),
    nested_block_doc: ($) =>
      seq(alias($._nested_block_start, "/*"), $._block_doc_body),
    _block_doc_body: ($) =>
      seq(
        repeat(choice(alias($._block_text, $.doc_text), $.nested_block_doc)),
        alias($._block_end, "*/"),
      ),
    item: ($) => rustItem($, itemInvocation($)),
    block_item: ($) => rustItem($),
    inner_attribute: ($) =>
      choice(
        $.inner_line_doc,
        $.inner_block_doc,
        seq(pound($), "!", $._attribute_body),
      ),
    outer_attribute: ($) =>
      choice(
        $.outer_line_doc,
        $.outer_block_doc,
        seq(pound($), $._attribute_body),
      ),
    attr: ($) =>
      choice($._attr_body, seq(keyword($, "unsafe"), $._unsafe_attribute_body)),
    _attribute_body: ($) => seq("[", $.attr, "]"),
    _unsafe_attribute_body: ($) => seq("(", $._attr_body, ")"),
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
      prec(
        1,
        seq(
          repeat($.outer_attribute),
          invocation($, invocationPath($), "statement"),
        ),
      ),
    item_invocation: ($) => invocation($, $.simple_path, "item"),
    macro_path: ($) => {
      const segment = $._simple_path_segment;
      const later = seq(
        alias($._macro_path_separator, "::"),
        segment,
        repeat(seq("::", segment)),
      );
      return choice(seq("::", segment, optional(later)), seq(segment, later));
    },

    simple_path: ($) => pathOf($._simple_path_segment),
    _simple_path_segment: ($) => choice($._identifier, simplePathKeyword($)),

    delim_token_tree: ($) => choice($._paren_or_bracket_tree, $._brace_tree),
    _paren_or_bracket_tree: ($) =>
      choice(parentTree($, "paren"), parentTree($, "bracket")),
    _brace_tree: ($) => parentTree($, "brace"),
    _nested_tree: ($) => delimited($, treeContents($)),
    _enclosing_paren_tree: ($) => parentTree($, "paren", true),
    _enclosing_bracket_tree: ($) => parentTree($, "bracket", true),
    _enclosing_brace_tree: ($) => parentTree($, "brace", true),
    _close_brace: ($) => choice("}", alias($._rbrace, "}")),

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
        alias($._shift_right, ">>"),
        alias($._shift_right_assign, ">>="),
        alias($._greater_equal, ">="),
        greaterThan($),
        equals($),
        colon($),
        slash($),
        pound($),
        $.inner_line_doc,
        $.outer_line_doc,
        $.inner_block_doc,
        $.outer_block_doc,
      ),
    _macro_token: ($) =>
      choice($._macro_atom, ...punctuation.filter((token) => token !== "$")),
    _macro_separator: ($) =>
      choice(
        $._macro_atom,
        ...punctuation.filter((token) => !["*", "+", "?"].includes(token)),
      ),
    raw_identifier: ($) =>
      seq(alias($._raw_identifier_prefix, "r#"), $.identifier_text),
    identifier_text: ($) => choice(token.immediate(wordPattern), $._split_word),
    lifetime_token: ($) => lifetime($, $._lifetime_start),
    _keyword_lifetime: ($) => lifetime($, $._keyword_lifetime_start),
    _special_lifetime: ($) => lifetime($, $._special_lifetime_start),
    _break_label_before_body: ($) =>
      lifetime($, $._break_label_before_body_start),
    _lifetime: ($) =>
      choice($.lifetime_token, alias($._special_lifetime, $.lifetime_token)),
    _decimal_integer: ($) => digitRun($, "integer", $._integer_digits),
    _based_integer: ($) =>
      choice(
        seq(alias($._binary_prefix, $.literal_prefix), $._based_digits),
        seq(alias($._octal_prefix, $.literal_prefix), $._based_digits),
        seq(
          alias($._hex_prefix, $.literal_prefix),
          digitRun($, "integer", null, $._hex_digits),
        ),
      ),
    _based_digits: ($) => digitRun($, "integer", null),
    integer_literal: ($) => integerLiteral($, literalEnd($)),
    _float_body: ($) => floatBody($),
    float_literal: ($) => seq($._float_body, literalEnd($)),
    decimal_point: () => token.immediate("."),
    _exponent: ($) =>
      seq(
        $.exponent_marker,
        optional($.exponent_sign),
        digitRun($, "exponent_digits", null),
      ),
    exponent_sign: () => token.immediate(choice("+", "-")),
    text_numeric_escape: ($) => numericEscape($, "text"),
    byte_numeric_escape: ($) => numericEscape($, "byte"),
    c_string_numeric_escape: ($) => numericEscape($, "c_string"),
    char_literal: ($) => characterLiteral($, "char"),
    byte_literal: ($) => characterLiteral($, "byte"),
    string_literal: stringLiteral("string"),
    byte_string_literal: stringLiteral("byte_string"),
    c_string_literal: stringLiteral("c_string"),
    raw_string_literal: stringLiteral("raw_string"),
    raw_byte_string_literal: stringLiteral("raw_byte_string"),
    raw_c_string_literal: stringLiteral("raw_c_string"),
    _quoted_literal: ($) =>
      choice(
        $.char_literal,
        $.byte_literal,
        $.string_literal,
        $.byte_string_literal,
        $.c_string_literal,
        $.raw_string_literal,
        $.raw_byte_string_literal,
        $.raw_c_string_literal,
      ),
    _literal: ($) =>
      choice($.integer_literal, $.float_literal, $._quoted_literal),
    _function_name: ($) =>
      choice(
        alias($._word, $.identifier),
        alias($._split_word, $.identifier),
        $.raw_identifier,
        ...weakIdentifiers($),
      ),
    _identifier: ($) =>
      choice(
        $.identifier,
        $.raw_identifier,
        ...weakIdentifiers($).map((word) => seq(word, $._word_end)),
      ),
    identifier: ($) => seq(choice($._word, $._split_word), $._word_end),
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
        "pub",
        choice(
          $._unrestricted_pub_end,
          seq($._word_end, $._restricted_visibility),
        ),
      ),
    _restricted_visibility: ($) =>
      seq(
        "(",
        choice(
          simplePathKeyword($),
          seq(keyword($, "in"), alias($.visibility_path, $.simple_path)),
        ),
        ")",
      ),
    visibility_path: ($) =>
      seq(
        choice(simplePathKeyword($), seq("::", $._simple_path_segment)),
        repeat(seq("::", $._simple_path_segment)),
      ),
    module: ($) =>
      seq(
        optional(keyword($, "unsafe")),
        keyword($, "mod"),
        field("name", $._identifier),
        choice(";", $._module_body),
      ),
    use_declaration: ($) => seq(keyword($, "use"), $.use_tree, ";"),
    use_tree: ($) =>
      choice(
        seq($.simple_path, optional($.as_clause)),
        seq(
          optional(seq(optional($.simple_path), "::")),
          choice("*", $._use_group),
        ),
      ),
    _use_group: ($) => seq("{", commaList($.use_tree), $._close_brace),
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
        $._enum_body,
      ),
    _enum_body: ($) => seq("{", commaList($.enum_variant), $._close_brace),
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
        optional(
          seq(
            optional(alias($.empty_where_clause, $.where_clause)),
            $.where_clause,
          ),
        ),
        ";",
      ),
    empty_where_clause: ($) => keyword($, "where"),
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
        optional(
          seq(
            equals($),
            field("default", choice($._literal_or_block_const, $._identifier)),
          ),
        ),
      ),
    _literal_or_block_const: ($) =>
      choice(
        $.block_expression,
        $.literal_expression,
        alias($.negative_const_literal, $.negation_expression),
      ),
    negative_const_literal: ($) =>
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
    _grouped_bound: ($) => seq("(", $._trait_bound, ")"),
    trait_bound: ($) => choice($._trait_bound, $._grouped_bound),
    _trait_path: ($) => $.type_path,
    _trait_bound: ($) => choice($._trait_path, $._prefixed_trait_bound),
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
        prec.right($._trait_path),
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
        alias($.dyn_one_bound, $.trait_object_type),
        alias($.impl_one_bound, $.impl_trait_type),
        alias($.bare_one_bound, $.trait_object_type),
      ),
    type_path: ($) => pathOf(pathSegment($, $.type_path_segment)),
    type_path_segment: ($) => $._type_path_segment,
    _type_path_segment: ($) =>
      choice(
        keyword($, "Self"),
        seq(
          genericSegment($),
          optional("::"),
          choice($._path_generic_args, $.type_path_fn),
        ),
      ),
    _function_type_result: ($) => seq("->", $._type_no_bounds),
    type_path_fn: ($) =>
      seq($._type_path_parameters, optional($._function_type_result)),
    _type_path_parameters: ($) => seq("(", commaList($._type), ")"),
    qualified_type_path: ($) => qualifiedPath($, $.type_path_segment),
    qualified_path_type: ($) =>
      seq(
        "<",
        field("type", $._type),
        optional(seq(keyword($, "as"), $._trait_path)),
        greaterThan($),
      ),
    _path_generic_args: ($) => seq($._generic_args_start, $.generic_args),
    generic_args: ($) =>
      seq(
        "<",
        leadingCommaList(
          $._lifetime,
          leadingCommaList($._generic_arg, typeBindings($)),
        ),
        greaterThan($),
      ),
    method_generic_args: ($) =>
      seq(
        "<",
        leadingCommaList(choice($._lifetime, $._generic_arg), typeBindings($)),
        greaterThan($),
      ),
    _generic_arg: ($) => choice($._type, $._literal_or_block_const),
    associated_type_binding: ($) =>
      seq(
        choice($._type_path_segment, $._simple_path_segment),
        choice(seq(equals($), $._type), colonBounds($)),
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
    _array_length: ($) => choice($._expression, $._inferred_length),
    _inferred_length: ($) =>
      choice(
        $.underscore_expression,
        alias($.grouped_inferred_length, $.grouped_expression),
      ),
    grouped_inferred_length: ($) => seq("(", $._inferred_length, ")"),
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
    dyn_one_bound: ($) => oneBound($, "dyn"),
    impl_one_bound: ($) => oneBound($, "impl"),
    bare_one_bound: ($) => alias($._prefixed_trait_bound, $.trait_bound),
    _prefixed_trait_bound: ($) =>
      seq(choice("?", $.for_lifetimes), $._trait_path),
    impl_trait_type: ($) => seq(keyword($, "impl"), $.bounds),
    trait_object_type: ($) =>
      choice(
        seq(keyword($, "dyn"), $.bounds),
        $.use_bound,
        alias($.bounds_with_plus, $.bounds),
      ),
    bounds_with_plus: ($) =>
      seq(
        choice(
          $._lifetime,
          $.use_bound,
          alias($._trait_path, $.trait_bound),
          alias($._prefixed_trait_bound, $.trait_bound),
          alias($.first_grouped_bound, $.trait_bound),
        ),
        "+",
        repeat(seq($._bound, "+")),
        optional($._bound),
      ),
    first_grouped_bound: ($) => $._grouped_bound,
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
      functionParameters($, $.bare_function_param),
    bare_function_param: ($) =>
      seq(
        repeat($.outer_attribute),
        choice(
          seq(
            optional(seq(choice($._identifier, keyword($, "_")), colon($))),
            choice($._type, "..."),
          ),
          $._misplaced_receiver,
        ),
      ),
    _extern_qualifier: ($) =>
      seq(
        keyword($, "extern"),
        optional(
          choice(
            alias($.abi_string, $.string_literal),
            alias($.abi_raw_string, $.raw_string_literal),
          ),
        ),
      ),
    abi_string: ($) => seq(stringBody($, "string"), $._literal_end),
    abi_raw_string: ($) => seq(stringBody($, "raw_string"), $._literal_end),
    macro_invocation: ($) => invocation($, invocationPath($), "expression"),
    function: ($) => functionItem($, $.function_parameters),
    _function_head: ($) =>
      seq(
        $._qualified_fn,
        field("name", $._function_name),
        optional($.generic_params),
      ),
    _qualified_fn: ($) =>
      seq(
        optional(keyword($, "const")),
        optional(keyword($, "async")),
        optional(itemSafety($)),
        optional($._extern_qualifier),
        keyword($, "fn"),
      ),
    _function_tail: ($) =>
      seq(
        optional(seq("->", field("return_type", $._type))),
        optional($.where_clause),
        choice(field("body", bodyBlock($)), ";"),
      ),
    function_parameters: ($) => functionParameters($, $.function_param),
    external_parameters: ($) =>
      functionParameters(
        $,
        $.function_param,
        choice(
          $.function_param,
          alias($.unnamed_variadic_param, $.function_param),
        ),
      ),
    receiver_param: ($) => seq(repeat($.outer_attribute), $.self_param),
    unnamed_variadic_param: ($) => seq(repeat($.outer_attribute), "..."),
    function_param: ($) =>
      seq(
        repeat($.outer_attribute),
        choice(
          seq(
            field("pattern", $._parameter_pattern),
            colon($),
            choice(field("type", $._type), "..."),
          ),
          $._misplaced_receiver,
        ),
      ),
    _receiver_name: ($) =>
      seq(optional(keyword($, "mut")), "self", $._receiver_end),
    _borrowed_receiver: ($) =>
      seq("&", optional($._lifetime), $._receiver_name),
    _misplaced_receiver: ($) =>
      seq(alias($.receiver_head, $.self_param), $._error_sentinel),
    receiver_head: ($) => choice($._receiver_name, $._borrowed_receiver),
    self_param: ($) =>
      choice(
        seq($._receiver_name, optional(seq(colon($), field("type", $._type)))),
        seq($._borrowed_receiver, optional(colon($))),
      ),
    constant_item: ($) =>
      constantDefinition(
        $,
        constantDeclaration($, choice($._identifier, keyword($, "_"))),
      ),
    _const_declaration: ($) => constantDeclaration($, $._identifier),
    static_item: ($) =>
      constantDefinition(
        $,
        seq(optional(itemSafety($)), $._static_declaration),
      ),
    _static_declaration: ($) =>
      seq(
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
        $._trait_body,
      ),
    inherent_impl: ($) =>
      seq(implHead($), field("type", $._type), implBody($, $._inherent_body)),
    trait_impl: ($) =>
      seq(
        optional(keyword($, "unsafe")),
        implHead($),
        optional(bang($)),
        field("trait", $._trait_path),
        keyword($, "for"),
        field("type", $._type),
        implBody($, $._trait_impl_body),
      ),
    associated_item: ($) =>
      associatedItem(
        $,
        choice(
          $.function,
          alias($.trait_constant, $.constant_item),
          alias($.associated_type_declaration, $.type_alias),
        ),
      ),
    _module_body: ($) => itemBody($, $.item),
    _trait_body: ($) => itemBody($, $.associated_item),
    _extern_body: ($) => itemBody($, $.external_item),
    _inherent_body: ($) =>
      itemBody($, alias($.inherent_item, $.associated_item)),
    _trait_impl_body: ($) =>
      itemBody($, alias($.trait_impl_item, $.associated_item)),
    inherent_item: ($) => associatedItem($, $._impl_member),
    trait_impl_item: ($) =>
      associatedItem($, choice($._impl_member, $.type_alias)),
    _impl_member: ($) =>
      choice($.function, alias($.impl_constant, $.constant_item)),
    impl_constant: ($) => constantDefinition($, $._const_declaration),
    trait_constant: ($) =>
      seq($._const_declaration, optional(initializer($)), ";"),
    extern_block: ($) =>
      seq(optional(keyword($, "unsafe")), $._extern_qualifier, $._extern_body),
    external_item: ($) =>
      associatedItem(
        $,
        choice(
          alias($.extern_function, $.function),
          alias($.extern_static, $.static_item),
        ),
      ),
    extern_function: ($) =>
      functionItem($, alias($.external_parameters, $.function_parameters)),
    extern_static: ($) =>
      seq(optional(itemSafety($)), $._static_declaration, ";"),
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
        "=>",
        field("transcriber", $.macro_transcriber),
      ),
    macro_matcher: ($) => delimited($, optional($._macro_matches)),
    _macro_matches: ($) =>
      seq(repeat($._macro_match), choice($._macro_match, "$")),
    _macro_match: ($) =>
      choice(
        $._macro_token,
        $.macro_matcher,
        seq("$", keyword($, "crate")),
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
    matcher_repetition: ($) => repetition($, $._macro_matches),
    macro_transcriber: ($) => delimited($, transcriberContents($)),
    _transcriber_token: ($) =>
      choice(
        $._macro_token,
        $.macro_transcriber,
        $.macro_metavariable,
        $.transcriber_repetition,
      ),
    macro_metavariable: ($) => seq("$", field("name", $._macro_name)),
    transcriber_repetition: ($) => repetition($, transcriberContents($)),
    ...rangeRules("value"),
    ...rangeRules("condition"),
    ...rangeRules("statement"),
    _expression_with_block: ($) =>
      choice(
        $.block_expression,
        $.const_block_expression,
        $.unsafe_block_expression,
        $.if_expression,
        $.loop_expression,
        $.match_expression,
      ),
    ...operators("value"),
    ...operators("condition"),
    ...operators("statement"),
    ...operators("macro"),
    ...operators("after_macro_range"),
    attributed_expression: ($) =>
      seq(
        repeat1($.outer_attribute),
        choice(
          $._value_attributable,
          $._expression_with_block,
          $._inner_attributed_expression,
        ),
      ),
    _element: ($) =>
      choice(
        $._expression,
        $._inner_attributed_expression,
        $.attributed_expression,
      ),
    attributed_statement_value: ($) =>
      seq(
        repeat1($.outer_attribute),
        choice(
          $._statement_attributable,
          alias($.inner_async, $.async_block_expression),
        ),
      ),
    _primary: ($) =>
      choice(
        $.literal_expression,
        alias($.path_call, $.call_expression),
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
      prec(1, choice($.path_in_expression, $.qualified_path_in_expression)),
    value_path_expression: ($) =>
      choice($.path_in_expression, $._value_qualified_path),
    _value_qualified_path: ($) =>
      seq($.qualified_path_in_expression, $._value_path_end),
    path_expression: ($) => $._expression_path,
    path_in_expression: ($) => pathOf(pathSegment($, $.path_expr_segment)),
    path_expr_segment: ($) =>
      choice(
        keyword($, "Self"),
        seq(genericSegment($), pathSegmentArguments($)),
      ),
    method_segment: ($) => {
      const args = seq(
        $._generic_args_start,
        alias($.method_generic_args, $.generic_args),
      );
      return prec(
        16,
        seq(pathName($), optional(pathSegmentArguments($, args))),
      );
    },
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
            field("value", $._expression),
            ";",
            field("length", $._array_length),
          ),
        ),
        "]",
      ),
    path_call: ($) => prec(15, pathCall($, $.call_arguments)),
    call_arguments: ($) => seq("(", optional($._elements), ")"),
    _index_operand: ($) => seq("[", field("index", $._expression), "]"),
    _element_commas: ($) => repeat1(seq($._element, ",")),
    _elements: ($) =>
      choice($._element, seq($._element_commas, optional($._element))),
    struct_expression: ($) =>
      prec(
        1,
        structWithFields(
          $,
          $._struct_expression_fields,
          choice($.path_in_expression, $._value_qualified_path),
        ),
      ),
    _struct_expression_fields: ($) =>
      seq(
        "{",
        optional($._struct_field_commas),
        optional(choice($.struct_expr_field, $.struct_base)),
        $._close_brace,
      ),
    _struct_field_commas: ($) => repeat1(seq($.struct_expr_field, ",")),
    struct_base: ($) => seq(rangeDots($), $._expression),
    struct_expr_field: ($) =>
      seq(
        repeat($.outer_attribute),
        choice(field("name", $._identifier), namedFieldValue($, $._expression)),
      ),
    _non_struct_assignee: ($) =>
      choice(
        $.underscore_expression,
        alias($.assignee_group, $.grouped_expression),
        alias($.assignee_tuple, $.tuple_expression),
        alias($.assignee_array, $.array_expression),
        alias($.assignee_call, $.call_expression),
      ),
    _misplaced_underscore: ($) =>
      seq($._leading_underscore, equals($), $._error_sentinel),
    _leading_underscore: ($) => prec(20, keyword($, "_")),
    _nested_assignee: ($) =>
      choice(
        $._non_struct_assignee,
        alias($.assignee_struct, $.struct_expression),
      ),
    _assignee_element: ($) =>
      choice(
        $._nested_assignee,
        alias($.attributed_assignee, $.attributed_expression),
      ),
    attributed_assignee: ($) =>
      seq(repeat1($.outer_attribute), $._nested_assignee),
    assignee_group: ($) => seq("(", $._nested_assignee, ")"),
    assignee_tuple: ($) =>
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
    assignee_array: ($) => seq("[", $._assignee_elements, "]"),
    assignee_call: ($) =>
      pathCall($, alias($.assignee_arguments, $.call_arguments)),
    assignee_arguments: ($) => seq("(", $._assignee_elements, ")"),
    assignee_struct: ($) => structWithFields($, $._assignee_fields),
    _assignee_fields: ($) => {
      const assignee = alias($.assignee_field, $.struct_expr_field);
      return seq(
        "{",
        optional($._struct_field_commas),
        choice(
          alias($.assignee_rest, $.struct_base),
          commaListWithTail(
            choice($.struct_expr_field, assignee),
            choice($.struct_base, alias($.assignee_rest, $.struct_base)),
            assignee,
          ),
        ),
        $._close_brace,
      );
    },
    assignee_rest: rangeDots,
    assignee_field: ($) =>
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
    condition_closure: ($) =>
      closure($, field("body", $._condition_expression)),
    condition_break: ($) =>
      choice(
        alias($._break_before_body, "break"),
        seq(
          keyword($, "break"),
          alias($._break_label_before_body, $.lifetime_token),
        ),
      ),
    return_expression: ($) => prec.right(keyword($, "return")),
    return_value: ($) => jumpValue($, "return", $._expression),
    break_expression: ($) =>
      prec.right(seq(keyword($, "break"), optional($.lifetime_token))),
    break_value: ($) => jumpValue($, "break", $._expression),
    typed_closure: ($) =>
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
    attributed_block: ($) =>
      seq(
        repeat1($.outer_attribute),
        choice($._expression_with_block, $._inner_attributed_block),
      ),
    _inner_attributed_expression: ($) =>
      choice(
        $._inner_attributed_block,
        alias($.inner_async, $.async_block_expression),
      ),
    _inner_attributed_block: ($) =>
      choice(
        innerBlock($),
        alias($.inner_const, $.const_block_expression),
        alias($.inner_unsafe, $.unsafe_block_expression),
        alias($.inner_match, $.match_expression),
        alias($.inner_labeled_block, $.loop_expression),
      ),
    inner_const: ($) => seq(keyword($, "const"), innerBlock($)),
    inner_unsafe: ($) => seq(keyword($, "unsafe"), innerBlock($)),
    inner_async: ($) => asyncBlock($, innerBlock($)),
    inner_match: ($) => matchExpression($, $._inner_match_body),
    inner_labeled_block: ($) => seq($.loop_label, innerBlock($)),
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
        alias($.block_item, $.item),
        $.macro_invocation_semi,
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
              seq(
                field("value", $._expression),
                optional(
                  seq(
                    alias($._let_else, "else"),
                    field("alternative", $.block_expression),
                  ),
                ),
              ),
              prec(
                20,
                seq(
                  field(
                    "value",
                    alias(
                      choice(
                        $.value_lazy_boolean_expression,
                        $.value_open_lazy_boolean_expression,
                      ),
                      $.lazy_boolean_expression,
                    ),
                  ),
                  $._let_else,
                  $._error_sentinel,
                ),
              ),
            ),
          ),
        ),
        ";",
      ),
    _statement_value: ($) =>
      choice(
        $._statement_expression,
        $._macro_expression,
        $._after_macro_range_expression,
        alias($.inner_async, $.async_block_expression),
        alias($.attributed_statement_value, $.attributed_expression),
      ),
    expression_statement: ($) =>
      choice(
        seq($._statement_value, ";"),
        prec.right(
          seq(
            choice(
              $._expression_with_block,
              $._inner_attributed_block,
              alias($.attributed_block, $.attributed_expression),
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
    conditions: ($) =>
      choice(
        $._condition_expression,
        $.let_chain,
        seq(
          choice(
            alias($.block_return, $.return_expression),
            alias($.block_break, $.break_expression),
          ),
          $._condition_end,
        ),
      ),
    block_return: ($) => jumpValue($, "return", $._block_jump_value),
    block_break: ($) => jumpValue($, "break", $._block_jump_value),
    _block_jump_value: ($) =>
      choice(alias($.block_range, $.range_expression), $.struct_expression),
    block_range: ($) =>
      seq(
        optional(field("start", $._value_boolean)),
        rangeOperator($),
        $._value_range_end_start,
        field("end", $._expression_with_block),
      ),
    let_chain: ($) => letChain($, "condition", $.let_condition),
    let_condition: ($) => letCondition($, "condition"),
    match_conditions: ($) => choice($._expression, $.match_guard_chain),
    match_guard_chain: ($) => letChain($, "value", $.match_guard_condition),
    match_guard_condition: ($) => letCondition($, "value"),
    loop_expression: ($) =>
      choice(
        seq(optional($.loop_label), $._loop_head, bodyBlock($)),
        seq($.loop_label, $.block_expression),
      ),
    _loop_head: ($) =>
      choice(
        keyword($, "loop"),
        seq(keyword($, "while"), field("condition", $.conditions)),
        seq(
          keyword($, "for"),
          field("pattern", $.pattern),
          keyword($, "in"),
          field("iterator", $._condition_expression),
        ),
      ),
    loop_label: ($) => seq($.lifetime_token, colon($)),
    match_expression: ($) => matchExpression($, $._match_body),
    _match_body: ($) => matchBody($),
    _inner_match_body: ($) => matchBody($, repeat1($.inner_attribute)),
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
        alias($.parameter_path_pattern, $.path_pattern),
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
    identifier_pattern: ($) => binding($, $._pattern_no_alt),
    wildcard_pattern: ($) => keyword($, "_"),
    rest_pattern: () => "..",
    // rustc checks numeric suffixes at the start of a pattern, before
    // accepting the literal. A leading minus or range operator already starts it.
    literal_pattern: ($) =>
      choice(
        alias($.pattern_literal, $.literal_expression),
        seq("-", $.literal_expression),
      ),
    pattern_literal: ($) =>
      choice(
        alias($.pattern_integer, $.integer_literal),
        alias($.pattern_float, $.float_literal),
        $._quoted_literal,
        keyword($, "true", "false"),
      ),
    pattern_integer: ($) =>
      integerLiteral(
        $,
        choice($._literal_end, integerSuffix($), floatSuffix($)),
        choice($._literal_end, integerSuffix($)),
      ),
    pattern_float: ($) =>
      seq($._float_body, choice($._literal_end, floatSuffix($))),
    path_pattern: ($) => $._expression_path,
    parameter_path_pattern: ($) =>
      choice(
        $.qualified_path_in_expression,
        alias($.parameter_path, $.path_in_expression),
      ),
    parameter_path: ($) =>
      pathOf(
        pathSegment($, $.path_expr_segment),
        choice(
          $.path_expr_segment,
          alias($.lone_parameter_path_keyword, $.path_expr_segment),
        ),
      ),
    lone_parameter_path_keyword: ($) => keyword($, "super", "crate"),
    reference_pattern: ($) =>
      seq(
        choice("&", "&&"),
        optional(keyword($, "mut")),
        choice(
          $._non_path_pattern,
          $.path_pattern,
          alias($.obsolete_range_pattern, $.range_pattern),
        ),
      ),
    grouped_pattern: ($) => seq("(", $.pattern, ")"),
    tuple_pattern: ($) =>
      seq(
        "(",
        optional(
          choice(
            $.rest_pattern,
            seq(alias($.rest_element, $.pattern), ",", commaList($.pattern)),
            seq(
              $.pattern,
              ",",
              elements($.pattern, alias($.rest_element, $.pattern)),
            ),
          ),
        ),
        ")",
      ),
    rest_element: ($) => $.rest_pattern,
    slice_pattern: ($) =>
      seq(
        "[",
        elements(
          alias($.slice_element, $.pattern),
          alias($.slice_rest, $.pattern),
        ),
        "]",
      ),
    slice_element: ($) =>
      choice(
        $._bounded_pattern,
        alias($.slice_binding, $.identifier_pattern),
        seq(optional($._pattern_no_alt), repeat1(seq("|", $._pattern_no_alt))),
      ),
    _bounded_pattern: ($) =>
      choice(
        $._non_binding_pattern,
        $.path_pattern,
        $.range_pattern,
        alias($._prefix_range_pattern, $.range_pattern),
        alias($.obsolete_range_pattern, $.range_pattern),
      ),
    slice_binding: ($) =>
      binding($, choice($._bounded_pattern, $.identifier_pattern)),
    slice_rest: ($) =>
      choice($.rest_pattern, alias($.slice_rest_binding, $.identifier_pattern)),
    slice_rest_binding: ($) =>
      seq(
        optional(bindingMode($)),
        field("name", $._identifier),
        subpattern($.rest_pattern),
      ),
    tuple_struct_pattern: ($) =>
      seq(field("path", $.path_in_expression), $._tuple_struct_pattern_fields),
    _tuple_struct_pattern_fields: ($) =>
      seq("(", elements($.pattern, alias($.rest_element, $.pattern)), ")"),
    struct_pattern: ($) => structWithFields($, $._struct_pattern_fields),
    _struct_pattern_fields: ($) =>
      seq(
        "{",
        optional(
          choice(
            $.rest_pattern,
            commaListWithTail($.struct_pattern_field, $.rest_pattern),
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
      seq($._range_pattern_bound, patternRangeOperator, $._range_pattern_end),
    open_range_pattern: ($) =>
      choice(seq($._range_pattern_bound, ".."), $._prefix_range_pattern),
    _prefix_range_pattern: ($) =>
      seq(patternRangeOperator, $._range_pattern_end),
    obsolete_range_pattern: ($) =>
      seq($._range_pattern_bound, "...", $._range_pattern_end),
    _range_pattern_bound: ($) => choice($.literal_pattern, $._expression_path),
    _range_pattern_end: ($) =>
      choice(alias($.range_end_literal, $.literal_pattern), $._expression_path),
    range_end_literal: ($) => seq(optional("-"), $.literal_expression),
  },
});
