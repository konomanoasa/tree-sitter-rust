(as_clause
  [
    (identifier) @variable
    (raw_identifier
      _ @variable)
  ])

(extern_crate
  [
    (identifier) @variable
    (raw_identifier
      _ @variable)
  ])

(identifier_pattern
  [
    (identifier) @variable
    (raw_identifier
      _ @variable)
  ])

(path_expr_segment
  [
    (identifier) @variable
    (raw_identifier
      _ @variable)
  ])

(simple_path
  [
    (identifier) @variable
    (raw_identifier
      _ @variable)
  ])

(type_path_segment
  [
    (identifier) @variable
    (raw_identifier
      _ @variable)
  ])

(use_bound
  [
    (identifier) @variable
    (raw_identifier
      _ @variable)
  ])

[
  "#!"
  "//"
  (comment_text)
  (comment_newline)
] @comment

(block_comment
  [
    "/*"
    "*/"
  ] @comment)

(nested_block_comment
  [
    "/*"
    "*/"
  ] @comment)

[
  "//!"
  "///"
  "/*!"
  "/**"
  (doc_text)
  (doc_newline)
] @comment.documentation

(inner_block_doc
  "*/" @comment.documentation)

(outer_block_doc
  "*/" @comment.documentation)

(nested_block_doc
  [
    "/*"
    "*/"
  ] @comment.documentation)

[
  (tuple_index)
  (number_digits)
] @number

(integer_literal
  [
    "_"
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
    "_"
    (number_digits)
    (literal_suffix)
  ] @number.float)

(character_content) @character

[
  (char_literal
    "'" @punctuation.delimiter)
  (byte_literal
    "'" @punctuation.delimiter)
]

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
  "_" @string.escape)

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
    (lifetime_token
      _ @attribute))
  (generic_args
    (lifetime_token
      _ @attribute))
  (lifetime_bounds
    (lifetime_token
      _ @attribute))
  (lifetime_param
    (lifetime_token
      _ @attribute))
  (reference_type
    (lifetime_token
      _ @attribute))
  (self_param
    (lifetime_token
      _ @attribute))
  (use_bound
    (lifetime_token
      _ @attribute))
  (where_predicate
    (lifetime_token
      _ @attribute))
]

[
  (break_expression
    (lifetime_token
      _ @label))
  (continue_expression
    (lifetime_token
      _ @label))
  (loop_label
    (lifetime_token
      _ @label))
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

[
  (matcher_repetition
    separator: [
      (raw_identifier
        _ @punctuation.delimiter)
      (lifetime_token
        _ @punctuation.delimiter)
    ])
  (transcriber_repetition
    separator: [
      (raw_identifier
        _ @punctuation.delimiter)
      (lifetime_token
        _ @punctuation.delimiter)
    ])
]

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
    "loop"
    "macro"
    "match"
    "mod"
    "move"
    "mut"
    "override"
    "priv"
    "pub"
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
    "loop"
    "macro"
    "match"
    "mod"
    "move"
    "mut"
    "override"
    "priv"
    "pub"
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
  "break" @keyword)

(continue_expression
  "continue" @keyword)

(loop_expression
  [
    "for"
    "in"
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

(simple_path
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
    (identifier) @module
    (raw_identifier
      _ @module)
  ])

(struct_item
  name: [
    (identifier) @type.definition
    (raw_identifier
      _ @type.definition)
  ])

(enumeration
  name: [
    (identifier) @type.definition
    (raw_identifier
      _ @type.definition)
  ])

(union_item
  name: [
    (identifier) @type.definition
    (raw_identifier
      _ @type.definition)
  ])

(type_alias
  name: [
    (identifier) @type.definition
    (raw_identifier
      _ @type.definition)
  ])

(trait_item
  name: [
    (identifier) @type.definition
    (raw_identifier
      _ @type.definition)
  ])

(enum_variant
  name: [
    (identifier) @constructor
    (raw_identifier
      _ @constructor)
  ])

(constant_item
  name: [
    (identifier) @constant
    (raw_identifier
      _ @constant)
  ])

(static_item
  name: [
    (identifier) @constant
    (raw_identifier
      _ @constant)
  ])

(const_param
  name: [
    (identifier) @constant
    (raw_identifier
      _ @constant)
  ])

(type_param
  name: [
    (identifier) @type.definition
    (raw_identifier
      _ @type.definition)
  ])

(type_path
  (type_path_segment
    [
      (identifier) @type
      (raw_identifier
        _ @type)
    ]) .)

(qualified_type_path
  (type_path_segment
    [
      (identifier) @type
      (raw_identifier
        _ @type)
    ]) .)

(associated_type_binding
  .
  [
    (identifier) @type
    (raw_identifier
      _ @type)
  ])

(function
  name: [
    (identifier) @function
    (raw_identifier
      _ @function)
  ])

(associated_item
  (function
    name: [
      (identifier) @function.method
      (raw_identifier
        _ @function.method)
    ]
    (function_parameters
      (function_param
        (self_param)))))

(function_param
  pattern: (identifier_pattern
    !pattern
    name: [
      (identifier) @variable.parameter
      (raw_identifier
        _ @variable.parameter)
    ]))

(closure_param
  pattern: (identifier_pattern
    !pattern
    name: [
      (identifier) @variable.parameter
      (raw_identifier
        _ @variable.parameter)
    ]))

(bare_function_param
  [
    (identifier) @variable.parameter
    (raw_identifier
      _ @variable.parameter)
  ])

(self_param
  "self" @variable.parameter.builtin)

(struct_field
  name: [
    (identifier) @variable.member
    (raw_identifier
      _ @variable.member)
  ])

(struct_expr_field
  name: [
    (identifier) @variable.member
    (raw_identifier
      _ @variable.member)
  ])

(struct_pattern_field
  name: [
    (identifier) @variable.member
    (raw_identifier
      _ @variable.member)
  ])

(field_expression
  name: [
    (identifier) @variable.member
    (raw_identifier
      _ @variable.member)
  ])

(call_expression
  function: (path_expression
    [
      (path_in_expression
        (path_expr_segment
          [
            (identifier) @function.call
            (raw_identifier
              _ @function.call)
          ]) .)
      (qualified_path_in_expression
        (path_expr_segment
          [
            (identifier) @function.call
            (raw_identifier
              _ @function.call)
          ]) .)
    ]))

(method_call_expression
  method: (path_expr_segment
    [
      (identifier) @function.method.call
      (raw_identifier
        _ @function.method.call)
    ]))

(attr
  path: (simple_path
    [
      (identifier) @attribute
      (raw_identifier
        _ @attribute)
    ] .))

(inner_attribute
  "!" @punctuation.special)

(macro_invocation
  path: (simple_path
    [
      (identifier) @function.macro
      (raw_identifier
        _ @function.macro)
    ] .))

(macro_invocation
  "!" @punctuation.special)

(macro_invocation_semi
  path: (simple_path
    [
      (identifier) @function.macro
      (raw_identifier
        _ @function.macro)
    ] .))

(macro_invocation_semi
  "!" @punctuation.special)

(simple_path
  [
    (identifier) @variable
    (raw_identifier
      _ @variable)
  ]
  .
  "::" .)

(macro_rules_definition
  "!" @punctuation.special)

(macro_rules_definition
  name: [
    (identifier) @function.macro
    (raw_identifier
      _ @function.macro)
  ])

(_
  "$"
  name: [
    "Self"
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
    "loop"
    "macro"
    "match"
    "mod"
    "move"
    "mut"
    "override"
    "priv"
    "pub"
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
  ] @variable.parameter)

(_
  "$"
  name: (raw_identifier
    _ @variable.parameter))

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

(macro_frag_spec
  (raw_identifier
    _ @type))
