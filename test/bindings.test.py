import unittest
from types import CapsuleType

import tree_sitter_rust

from tree_sitter import Language, Parser, Query, QueryCursor


class BindingsTest(unittest.TestCase):
    def test_raw_string_function_has_a_name_capture(self):
        capsule = tree_sitter_rust.language()
        self.assertIsInstance(capsule, CapsuleType)
        language = Language(capsule)
        self.assertEqual(language.name, "rust")
        source = b'fn sample(){r#"ready"#}'
        root = Parser(language).parse(source).root_node
        self.assertEqual(root.type, "crate")
        self.assertEqual(root.text, source)
        self.assertFalse(root.has_error)
        query = Query(language, tree_sitter_rust.HIGHLIGHTS_QUERY)
        names = QueryCursor(query).captures(root)["function"]
        self.assertEqual([node.text for node in names], [b"sample"])


if __name__ == "__main__":
    unittest.main()
