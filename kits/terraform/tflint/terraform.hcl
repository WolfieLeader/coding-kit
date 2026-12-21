# The TFLint configuration of the coding-kit Terraform kit: every rule of the terraform ruleset
# built into TFLint, decided in kits/terraform/rules/terraform.yaml, where each reason is. A project
# writes its .tflint.hcl from this file and the file of each cloud ruleset it uses:
#   cat terraform.hcl aws.hcl > .tflint.hcl
# A rule is on here or off, and no tflint-ignore comment silences one that is on. To turn one
# off, set enabled = false in .tflint.hcl and say why beside it.
# Generated: go test ./kits/terraform -run TestTFLintConfig -update writes tflint/terraform.hcl.

config {
  disabled_by_default = true
  call_module_type    = "local"
}

plugin "terraform" {
  enabled = true
}

rule "terraform_deprecated_index" {
  enabled   = true
  ignorable = false
}

rule "terraform_deprecated_interpolation" {
  enabled   = true
  ignorable = false
}

rule "terraform_deprecated_lookup" {
  enabled   = true
  ignorable = false
}

rule "terraform_documented_outputs" {
  enabled   = true
  ignorable = false
}

rule "terraform_documented_variables" {
  enabled   = true
  ignorable = false
}

rule "terraform_empty_list_equality" {
  enabled   = true
  ignorable = false
}

rule "terraform_json_syntax" {
  enabled   = true
  ignorable = false
}

rule "terraform_map_duplicate_keys" {
  enabled   = true
  ignorable = false
}

rule "terraform_module_version" {
  enabled   = true
  ignorable = false
  exact = true
}

rule "terraform_required_providers" {
  enabled   = true
  ignorable = false
}

rule "terraform_required_version" {
  enabled   = true
  ignorable = false
}

rule "terraform_typed_variables" {
  enabled   = true
  ignorable = false
}

rule "terraform_unused_declarations" {
  enabled   = true
  ignorable = false
}
