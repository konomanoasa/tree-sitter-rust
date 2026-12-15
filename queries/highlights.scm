(as_clause
  [
    (identifier)
    (raw_identifier)
  ] @variable)

(extern_crate
  [
    (identifier)
    (raw_identifier)
  ] @variable)

(identifier_pattern
  [
    (identifier)
    (raw_identifier)
  ] @variable)

(path_expr_segment
  [
    (identifier)
    (raw_identifier)
  ] @variable)

(simple_path
  [
    (identifier)
    (raw_identifier)
  ] @variable)

(type_path_segment
  [
    (identifier)
    (raw_identifier)
  ] @variable)

(use_bound
  [
    (identifier)
    (raw_identifier)
  ] @variable)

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

(literal_expression
  [
    "false"
    "true"
  ] @boolean)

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

(_
  operator: _ @operator)

(associated_type_binding
  "=" @operator)

(attr
  "=" @operator)

(bare_function_param
  "..." @operator)

(bare_function_type
  "->" @operator)

(borrow_expression
  [
    "&"
    "&&"
  ] @operator)

(bounds
  "+" @operator)

(closure_expression
  "->" @operator)

(const_param
  "=" @operator)

(constant_item
  "=" @operator)

(dereference_expression
  "*" @operator)

(enum_variant
  "=" @operator)

(function
  "->" @operator)

(function_param
  "..." @operator)

(identifier_pattern
  "@" @operator)

(let_chain
  "&&" @operator)

(let_condition
  "=" @operator)

(let_statement
  "=" @operator)

(lifetime_bounds
  "+" @operator)

(literal_pattern
  "-" @operator)

(macro_rule
  "=>" @operator)

(match_arm
  "=>" @operator)

(match_guard_chain
  "&&" @operator)

(match_guard_condition
  "=" @operator)

(pattern
  "|" @operator)

(range_expression
  [
    ".."
    "..="
  ] @operator)

(range_pattern
  [
    ".."
    "..="
    "..."
  ] @operator)

(raw_pointer_type
  "*" @operator)

(reference_pattern
  [
    "&"
    "&&"
  ] @operator)

(reference_type
  "&" @operator)

(rest_pattern
  ".." @operator)

(self_param
  "&" @operator)

(static_item
  "=" @operator)

(struct_base
  ".." @operator)

(trait_bound
  "?" @operator)

(trait_impl
  "!" @operator)

(try_propagation_expression
  "?" @operator)

(type_alias
  "=" @operator)

(type_param
  "=" @operator)

(type_path_fn
  "->" @operator)

(use_tree
  "*" @operator)

(inner_attribute
  "#" @punctuation.special)

(outer_attribute
  "#" @punctuation.special)

(macro_binding
  "$" @punctuation.special)

(macro_metavariable
  "$" @punctuation.special)

(matcher_repetition
  "$" @punctuation.special
  .
  [
    (line_comment)
    (block_comment)
  ]*
  .
  "(")

(transcriber_repetition
  "$" @punctuation.special
  .
  [
    (line_comment)
    (block_comment)
  ]*
  .
  "(")

(matcher_repetition
  separator: [
    "!"
    "!="
    "#"
    "$"
    "%"
    "%="
    "&"
    "&&"
    "&="
    "*="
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
    "<-"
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
    "@"
    "Self"
    "^"
    "^="
    "_"
    "abstract"
    "as"
    "async"
    "await"
    "become"
    "box"
    "break"
    "const"
    "continue"
    "crate"
    "do"
    "dyn"
    "else"
    "enum"
    "extern"
    "false"
    "final"
    "fn"
    "for"
    "gen"
    (identifier)
    "if"
    "impl"
    "in"
    "let"
    (lifetime_token)
    "loop"
    "macro"
    "match"
    "mod"
    "move"
    "mut"
    "override"
    "priv"
    "pub"
    (raw_identifier)
    "ref"
    "return"
    "self"
    "static"
    "struct"
    "super"
    "trait"
    "true"
    "try"
    "type"
    "typeof"
    "unsafe"
    "unsized"
    "use"
    "virtual"
    "where"
    "while"
    "yield"
    "|"
    "|="
    "||"
    "~"
  ] @punctuation.delimiter)

(transcriber_repetition
  separator: [
    "!"
    "!="
    "#"
    "$"
    "%"
    "%="
    "&"
    "&&"
    "&="
    "*="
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
    "<-"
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
    "@"
    "Self"
    "^"
    "^="
    "_"
    "abstract"
    "as"
    "async"
    "await"
    "become"
    "box"
    "break"
    "const"
    "continue"
    "crate"
    "do"
    "dyn"
    "else"
    "enum"
    "extern"
    "false"
    "final"
    "fn"
    "for"
    "gen"
    (identifier)
    "if"
    "impl"
    "in"
    "let"
    (lifetime_token)
    "loop"
    "macro"
    "match"
    "mod"
    "move"
    "mut"
    "override"
    "priv"
    "pub"
    (raw_identifier)
    "ref"
    "return"
    "self"
    "static"
    "struct"
    "super"
    "trait"
    "true"
    "try"
    "type"
    "typeof"
    "unsafe"
    "unsized"
    "use"
    "virtual"
    "where"
    "while"
    "yield"
    "|"
    "|="
    "||"
    "~"
  ] @punctuation.delimiter)

(as_clause
  "as" @keyword)

(for_lifetimes
  "for" @keyword)

(impl_trait_type
  "impl" @keyword)

(inherent_impl
  "impl" @keyword)

(let_condition
  "let" @keyword)

(let_statement
  "let" @keyword)

(loop_expression
  "in" @keyword)

(match_guard_condition
  "let" @keyword)

(qualified_path_type
  "as" @keyword)

(trait_impl
  [
    "for"
    "impl"
  ] @keyword)

(visibility
  "in" @keyword)

(where_clause
  "where" @keyword)

(async_block_expression
  "move" @keyword.modifier)

(attr
  "unsafe" @keyword.modifier)

(bare_function_type
  [
    "extern"
    "unsafe"
  ] @keyword.modifier)

(borrow_expression
  [
    "const"
    "mut"
  ] @keyword.modifier)

(closure_expression
  "move" @keyword.modifier)

(const_block_expression
  "const" @keyword.modifier)

(const_param
  "const" @keyword.modifier)

(constant_item
  "const" @keyword.modifier)

(extern_block
  [
    "extern"
    "unsafe"
  ] @keyword.modifier)

(function
  [
    "const"
    "extern"
    "safe"
    "unsafe"
  ] @keyword.modifier)

(identifier_pattern
  [
    "mut"
    "ref"
  ] @keyword.modifier)

(module
  "unsafe" @keyword.modifier)

(raw_pointer_type
  [
    "const"
    "mut"
  ] @keyword.modifier)

(reference_pattern
  "mut" @keyword.modifier)

(reference_type
  "mut" @keyword.modifier)

(self_param
  "mut" @keyword.modifier)

(static_item
  [
    "mut"
    "safe"
    "static"
    "unsafe"
  ] @keyword.modifier)

(struct_pattern_field
  [
    "mut"
    "ref"
  ] @keyword.modifier)

(trait_impl
  "unsafe" @keyword.modifier)

(trait_item
  "unsafe" @keyword.modifier)

(trait_object_type
  "dyn" @keyword.modifier)

(unsafe_block_expression
  "unsafe" @keyword.modifier)

(visibility
  "pub" @keyword.modifier)

(enumeration
  "enum" @keyword.type)

(struct_item
  "struct" @keyword.type)

(trait_item
  "trait" @keyword.type)

(type_alias
  "type" @keyword.type)

(union_item
  "union" @keyword.type)

(bare_function_type
  "fn" @keyword.function)

(function
  "fn" @keyword.function)

(async_block_expression
  "async" @keyword.coroutine)

(await_expression
  "await" @keyword.coroutine)

(closure_expression
  "async" @keyword.coroutine)

(function
  "async" @keyword.coroutine)

(if_expression
  [
    "if"
    "else"
  ] @keyword.conditional)

(let_statement
  "else" @keyword.conditional)

(match_arm
  "if" @keyword.conditional)

(match_expression
  "match" @keyword.conditional)

(break_expression
  "break" @keyword.repeat)

(continue_expression
  "continue" @keyword.repeat)

(loop_expression
  [
    "loop"
    "while"
  ] @keyword.repeat)

(return_expression
  "return" @keyword.return)

(module
  "mod" @keyword.import)

(use_bound
  "use" @keyword.import)

(use_declaration
  "use" @keyword.import)

(macro_rules_definition
  "macro_rules" @keyword.directive.define)

(associated_type_binding
  "Self" @type.builtin)

(path_expr_segment
  "Self" @type.builtin)

(type_path_segment
  "Self" @type.builtin)

(use_bound
  "Self" @type.builtin)

(associated_type_binding
  "self" @variable.builtin)

(extern_crate
  "self" @variable.builtin)

(path_expr_segment
  "self" @variable.builtin)

(simple_path
  "self" @variable.builtin)

(type_path_segment
  "self" @variable.builtin)

(visibility
  "self" @variable.builtin)

(associated_type_binding
  [
    "crate"
    "super"
  ] @module.builtin)

(path_expr_segment
  [
    "crate"
    "super"
  ] @module.builtin)

(simple_path
  [
    "crate"
    "super"
  ] @module.builtin)

(type_path_segment
  [
    "crate"
    "super"
  ] @module.builtin)

(visibility
  [
    "crate"
    "super"
  ] @module.builtin)

(as_clause
  "_" @character.special)

(bare_function_param
  "_" @character.special)

(constant_item
  "_" @character.special)

(inferred_type
  "_" @character.special)

(underscore_expression
  "_" @character.special)

(wildcard_pattern
  "_" @character.special)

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

(macro_metavariable
  name: _ @variable)

(macro_metavariable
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
