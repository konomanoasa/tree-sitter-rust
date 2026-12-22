package tree_sitter_rust_test

import (
	"testing"

	grammar "github.com/konomanoasa/tree-sitter-rust/bindings/go"
	sitter "github.com/tree-sitter/go-tree-sitter"
)

func TestParsesRustFunctionWithRawString(t *testing.T) {
	source := []byte(`fn sample(){r#"ready"#}`)
	language := sitter.NewLanguage(grammar.Language())
	parser := sitter.NewParser()
	defer parser.Close()
	if err := parser.SetLanguage(language); err != nil {
		t.Fatal(err)
	}
	tree := parser.Parse(source, nil)
	if tree == nil {
		t.Fatal("parser returned no tree")
	}
	defer tree.Close()
	root := tree.RootNode()
	if root.Kind() != "crate" || root.HasError() || root.Utf8Text(source) != string(source) {
		t.Fatalf("expected a complete crate, got %s", root.ToSexp())
	}
}
