variable "name" {
  description = "The bucket's name."
  type        = string
}

variable "admin_password" {
  description = "The password nobody prints."
  type        = string
  sensitive   = true
}

# An empty default holds no secret: the module makes a key when none is passed.
variable "api_key" {
  description = "The API key. Empty makes one."
  type        = string
  sensitive   = true
  default     = ""
}
