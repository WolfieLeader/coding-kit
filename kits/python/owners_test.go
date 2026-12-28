package python

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"testing"
)

// TestOwners proves each `owner` of ruff.yaml. In the example of the rule's
// own documentation the owner reports a line that the rule reports, or in the
// sample below it reports the one mistake in the file. So a rule is only off
// for another one that does its work.
func TestOwners(t *testing.T) {
	t.Parallel()

	k := load(t)
	examples := documented(t, "ruff", "rule", "--all")
	files, owners := map[string]string{}, map[string][]string{}

	for _, g := range k.ruffGroups() {
		if len(g.Owner) == 0 {
			continue
		}

		for _, rule := range g.Rules {
			owners[rule] = g.Owner

			for i, code := range append(slices.Clone(examples[rule]), ownerSamples[rule]) {
				files[fmt.Sprintf("%s/example_%d.py", strings.ReplaceAll(rule, "-", "_"), i)] = code
			}
		}
	}

	dir := project(t, "service", files)
	byOwner := slices.Concat(ruff(t, dir), ty(t, dir))

	proved := map[string]bool{}
	// The sample is the last file of its rule.
	sample := func(rule string) string {
		return fmt.Sprintf("%s/example_%d.py", strings.ReplaceAll(rule, "-", "_"), len(examples[rule]))
	}

	for _, f := range ruff(t, dir, "--select", strings.Join(slices.Collect(maps.Keys(owners)), ",")) {
		for _, owner := range owners[f.rule] {
			if slices.ContainsFunc(byOwner, func(o finding) bool {
				return o.rule == strings.TrimPrefix(owner, "ty:") && o.file == f.file && (o.line == f.line || f.file == sample(f.rule))
			}) {
				proved[f.rule] = true
			}
		}
	}

	for _, rule := range slices.Sorted(maps.Keys(owners)) {
		if !proved[rule] {
			t.Errorf("%s is left to %v, and no example shows a line that both report", rule, owners[rule])
		}
	}
}

// ownerSamples are for the rules whose documentation shows no line that both
// report. Each holds one mistake.
var ownerSamples = map[string]string{
	"F405":    "from os import *\n\nprint(path)\n",
	"F407":    "from __future__ import orders\n",
	"PLE0100": "class Order:\n    def __init__(self) -> None:\n        yield 1\n",
	"PLE0101": "class Order:\n    def __init__(self) -> None:\n        return 1\n",
	"PLE0115": "def total(price: int) -> None:\n    global price\n    nonlocal price\n",
	"PLE0118": "total = 1\n\n\ndef add() -> None:\n    print(total)\n    global total\n",
	"PLE0307": "class Order:\n    def __str__(self) -> int:\n        return 1\n",
	"PLE0309": "class Order:\n    def __hash__(self) -> str:\n        return \"\"\n",
	"PLR0206": "class Order:\n    @property\n    def total(self, rate: int) -> int:\n        return rate\n\n\nprint(Order().total)\n",
	"PT009":   "import unittest\n\n\nclass TestOrder(unittest.TestCase):\n    def test_total(self) -> None:\n        self.assertEqual(1, 1)\n",
	"PT027": "import unittest\n\n\nclass TestOrder(unittest.TestCase):\n    def test_total(self) -> None:\n" +
		"        with self.assertRaises(ValueError):\n            int(\"\")\n",
	"PYI057": "from collections.abc import ByteString\n\nDATA: ByteString\n",
	"RET502": "def total(paid: bool) -> int:\n    if paid:\n        return\n    return 1\n",
	"RET503": "def total(paid: bool) -> int:\n    if paid:\n        return 1\n",
	"RUF049": "from dataclasses import dataclass\nfrom enum import Enum\n\n\n@dataclass\nclass State(Enum):\n    PAID = 1\n",
	"S310":   "import urllib.request\n\n\ndef load(url: str) -> None:\n    urllib.request.urlopen(url)\n",
}
