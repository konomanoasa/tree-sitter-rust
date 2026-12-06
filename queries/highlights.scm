[
  (identifier)
  (raw_identifier)
] @variable

[
  (shebang)
  (line_comment)
  (block_comment)
] @comment

[
  (inner_line_doc)
  (outer_line_doc)
  (inner_block_doc)
  (outer_block_doc)
] @comment.documentation

[
  (tuple_index)
  (number_digits)
] @number

(integer_literal
  [
    (literal_prefix)
    (literal_suffix)
  ] @number)

[
  (decimal_point)
  (exponent_marker)
  (exponent_sign)
] @number.float

(float_literal
  [
    (number_digits)
    (literal_suffix)
  ] @number.float)

[
  "'"
  (character_content)
] @character

(char_literal
  (literal_suffix) @character)

(byte_literal
  [
    (literal_prefix)
    (literal_suffix)
  ] @character)

[
  "\""
  (raw_string_hashes)
] @punctuation.delimiter

(string_content) @string

(string_literal
  (literal_suffix) @string)

(byte_string_literal
  [
    (literal_prefix)
    (literal_suffix)
  ] @string)

(c_string_literal
  [
    (literal_prefix)
    (literal_suffix)
  ] @string)

(raw_string_literal
  [
    (literal_prefix)
    (literal_suffix)
  ] @string)

(raw_byte_string_literal
  [
    (literal_prefix)
    (literal_suffix)
  ] @string)

(raw_c_string_literal
  [
    (literal_prefix)
    (literal_suffix)
  ] @string)

(escape_sequence
  !prefix) @string.escape

[
  (escape_prefix)
  (escape_digits)
] @string.escape

[
  "false"
  "true"
] @boolean

[
  (bounds
    (lifetime_token) @attribute)
  (generic_args
    (lifetime_token) @attribute)
  (lifetime_bounds
    (lifetime_token) @attribute)
  (lifetime_param
    (lifetime_token) @attribute)
  (reference_type
    (lifetime_token) @attribute)
  (self_param
    (lifetime_token) @attribute)
  (use_bound
    (lifetime_token) @attribute)
  (where_predicate
    (lifetime_token) @attribute)
]

[
  (break_expression
    (lifetime_token) @label)
  (continue_expression
    (lifetime_token) @label)
  (loop_label
    (lifetime_token) @label)
]

[
  "("
  ")"
  "["
  "]"
  "{"
  "}"
] @punctuation.bracket

(escape_sequence
  [
    "{"
    "}"
  ] @string.escape)

[
  ","
  ";"
  ":"
  "::"
  "."
] @punctuation.delimiter

[
  "!"
  "!="
  "%"
  "%="
  "&"
  "&&"
  "&="
  "*"
  "*="
  "+"
  "+="
  "-"
  "-="
  "->"
  ".."
  "..."
  "..="
  "/"
  "/="
  "<"
  "<<"
  "<<="
  "<="
  "="
  "=="
  "=>"
  ">"
  ">="
  ">>"
  ">>="
  "?"
  "@"
  "^"
  "^="
  "|"
  "|="
  "||"
] @operator

[
  "#"
  "$"
] @punctuation.special

[
  "as"
  "for"
  "impl"
  "in"
  "let"
  "where"
] @keyword

[
  "pub"
  "const"
  "dyn"
  "extern"
  "move"
  "mut"
  "ref"
  "safe"
  "static"
  "unsafe"
] @keyword.modifier

[
  "struct"
  "union"
  "enum"
  "type"
  "trait"
] @keyword.type

"fn" @keyword.function

[
  "async"
  "await"
] @keyword.coroutine

[
  "if"
  "else"
  "match"
] @keyword.conditional

[
  "loop"
  "while"
  "break"
  "continue"
] @keyword.repeat

"return" @keyword.return

[
  "use"
  "mod"
] @keyword.import

"macro_rules" @keyword.directive.define

"Self" @type.builtin

"self" @variable.builtin

[
  "crate"
  "super"
] @module.builtin

"_" @character.special

(extern_crate
  [
    "extern"
    "crate"
  ] @keyword.import)

(loop_expression
  "for" @keyword.repeat)

(type_cast_expression
  "as" @keyword.operator)

(borrow_expression
  "raw" @keyword.modifier)

(generic_args
  [
    "<"
    ">"
  ] @punctuation.bracket)

(generic_params
  [
    "<"
    ">"
  ] @punctuation.bracket)

(qualified_path_type
  [
    "<"
    ">"
  ] @punctuation.bracket)

(use_bound
  [
    "<"
    ">"
  ] @punctuation.bracket)

(closure_expression
  [
    "|"
    "||"
  ] @punctuation.bracket)

(never_type
  "!" @type.builtin)

(module
  name: [
    (identifier)
    (raw_identifier)
  ] @module)

(struct_item
  name: [
    (identifier)
    (raw_identifier)
  ] @type.definition)

(enumeration
  name: [
    (identifier)
    (raw_identifier)
  ] @type.definition)

(union_item
  name: [
    (identifier)
    (raw_identifier)
  ] @type.definition)

(type_alias
  name: [
    (identifier)
    (raw_identifier)
  ] @type.definition)

(trait_item
  name: [
    (identifier)
    (raw_identifier)
  ] @type.definition)

(enum_variant
  name: [
    (identifier)
    (raw_identifier)
  ] @constructor)

(constant_item
  name: [
    (identifier)
    (raw_identifier)
  ] @constant)

(static_item
  name: [
    (identifier)
    (raw_identifier)
  ] @constant)

(const_param
  name: [
    (identifier)
    (raw_identifier)
  ] @constant)

(type_param
  name: [
    (identifier)
    (raw_identifier)
  ] @type)

(type_path
  (type_path_segment
    [
      (identifier)
      (raw_identifier)
    ] @type) .)

(qualified_type_path
  (type_path_segment
    [
      (identifier)
      (raw_identifier)
    ] @type) .)

(associated_type_binding
  .
  [
    (identifier)
    (raw_identifier)
  ] @type)

(function
  name: [
    (identifier)
    (raw_identifier)
  ] @function)

(associated_item
  (function
    name: [
      (identifier)
      (raw_identifier)
    ] @function.method
    (function_parameters
      (function_param
        (self_param)))))

(function_param
  pattern: (identifier_pattern
    !pattern
    name: [
      (identifier)
      (raw_identifier)
    ] @variable.parameter))

(closure_param
  pattern: (identifier_pattern
    !pattern
    name: [
      (identifier)
      (raw_identifier)
    ] @variable.parameter))

(bare_function_param
  [
    (identifier)
    (raw_identifier)
  ] @variable.parameter)

(self_param
  "self" @variable.parameter.builtin)

(struct_field
  name: [
    (identifier)
    (raw_identifier)
  ] @variable.member)

(struct_expr_field
  name: [
    (identifier)
    (raw_identifier)
  ] @variable.member)

(struct_pattern_field
  name: [
    (identifier)
    (raw_identifier)
  ] @variable.member)

(field_expression
  name: [
    (identifier)
    (raw_identifier)
  ] @variable.member)

(call_expression
  function: (path_expression
    [
      (path_in_expression
        (path_expr_segment
          [
            (identifier)
            (raw_identifier)
          ] @function.call) .)
      (qualified_path_in_expression
        (path_expr_segment
          [
            (identifier)
            (raw_identifier)
          ] @function.call) .)
    ]))

(method_call_expression
  method: (path_expr_segment
    [
      (identifier)
      (raw_identifier)
    ] @function.method.call))

(attr
  path: (simple_path
    [
      (identifier)
      (raw_identifier)
    ] @attribute .))

(inner_attribute
  "!" @punctuation.special)

(macro_invocation
  path: (simple_path
    [
      (identifier)
      (raw_identifier)
    ] @function.macro .))

(macro_invocation
  "!" @punctuation.special)

(macro_invocation_semi
  path: (simple_path
    [
      (identifier)
      (raw_identifier)
    ] @function.macro .))

(macro_invocation_semi
  "!" @punctuation.special)

(simple_path
  [
    (identifier)
    (raw_identifier)
  ] @variable
  .
  "::" .)

(macro_rules_definition
  "!" @punctuation.special)

(macro_rules_definition
  name: [
    (identifier)
    (raw_identifier)
  ] @function.macro)

(macro_binding
  name: _ @variable.parameter)

(macro_reference
  name: _ @variable.parameter)

(macro_reference
  name: "crate" @module.builtin)

(macro_frag_spec
  [
    "block"
    "expr"
    "expr_2021"
    "ident"
    "item"
    "lifetime"
    "literal"
    "meta"
    "pat"
    "pat_param"
    "path"
    "stmt"
    "tt"
    "ty"
    "vis"
  ] @type)
