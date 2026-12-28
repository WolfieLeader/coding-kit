data "aws_iam_policy_document" "deploy" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = ["arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:acme/api:environment:prod"]
    }
  }
}

resource "aws_iam_role" "deploy" {
  name               = "deploy"
  assume_role_policy = data.aws_iam_policy_document.deploy.json
}

resource "aws_vpc_security_group_ingress_rule" "orders" {
  security_group_id            = "sg-0123456789abcdef0"
  referenced_security_group_id = "sg-0fedcba9876543210"
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}
