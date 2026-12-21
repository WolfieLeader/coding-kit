# The tflint-ruleset-google part of the coding-kit Terraform kit's TFLint configuration: every
# rule decided in kits/terraform/rules/google.yaml, where each reason is. A project appends it
# to the kit's terraform.hcl in its .tflint.hcl:
#   cat terraform.hcl aws.hcl > .tflint.hcl
# A rule is on here or off, and no tflint-ignore comment silences one that is on. To turn one
# off, set enabled = false in .tflint.hcl and say why beside it.
# Generated: go test ./kits/terraform -run TestTFLintConfig -update writes tflint/google.hcl.

plugin "google" {
  enabled = true
  version = "0.41.0"
  source  = "github.com/terraform-linters/tflint-ruleset-google"
}

rule "google_access_context_manager_authorized_orgs_desc_invalid_asset_type" {
  enabled   = true
  ignorable = false
}

rule "google_access_context_manager_authorized_orgs_desc_invalid_authorization_direction" {
  enabled   = true
  ignorable = false
}

rule "google_access_context_manager_authorized_orgs_desc_invalid_authorization_type" {
  enabled   = true
  ignorable = false
}

rule "google_access_context_manager_service_perimeter_invalid_perimeter_type" {
  enabled   = true
  ignorable = false
}

rule "google_active_directory_domain_trust_invalid_trust_direction" {
  enabled   = true
  ignorable = false
}

rule "google_active_directory_domain_trust_invalid_trust_type" {
  enabled   = true
  ignorable = false
}

rule "google_alloydb_backup_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_alloydb_cluster_invalid_cluster_type" {
  enabled   = true
  ignorable = false
}

rule "google_alloydb_cluster_invalid_subscription_type" {
  enabled   = true
  ignorable = false
}

rule "google_alloydb_instance_invalid_activation_policy" {
  enabled   = true
  ignorable = false
}

rule "google_alloydb_instance_invalid_availability_type" {
  enabled   = true
  ignorable = false
}

rule "google_alloydb_instance_invalid_instance_type" {
  enabled   = true
  ignorable = false
}

rule "google_alloydb_user_invalid_user_type" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_api_product_invalid_approval_type" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_api_product_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_api_product_invalid_quota_counter_scope" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_app_group_invalid_status" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_data_collector_invalid_data_collector_id" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_data_collector_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_environment_invalid_api_proxy_type" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_environment_invalid_deployment_type" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_environment_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_organization_invalid_retention" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_organization_invalid_runtime_type" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_security_action_invalid_state" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_security_feedback_invalid_feedback_type" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_security_feedback_invalid_reason" {
  enabled   = true
  ignorable = false
}

rule "google_apigee_target_server_invalid_protocol" {
  enabled   = true
  ignorable = false
}

rule "google_app_engine_domain_mapping_invalid_override_strategy" {
  enabled   = true
  ignorable = false
}

rule "google_app_engine_firewall_rule_invalid_action" {
  enabled   = true
  ignorable = false
}

rule "google_app_engine_flexible_app_version_invalid_serving_status" {
  enabled   = true
  ignorable = false
}

rule "google_artifact_registry_repository_invalid_mode" {
  enabled   = true
  ignorable = false
}

rule "google_artifact_registry_rule_invalid_action" {
  enabled   = true
  ignorable = false
}

rule "google_artifact_registry_rule_invalid_operation" {
  enabled   = true
  ignorable = false
}

rule "google_backup_dr_backup_vault_invalid_access_restriction" {
  enabled   = true
  ignorable = false
}

rule "google_backup_dr_backup_vault_invalid_backup_retention_inheritance" {
  enabled   = true
  ignorable = false
}

rule "google_backup_dr_management_server_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_beyondcorp_security_gateway_application_invalid_schema" {
  enabled   = true
  ignorable = false
}

rule "google_beyondcorp_security_gateway_invalid_location" {
  enabled   = true
  ignorable = false
}

rule "google_biglake_iceberg_catalog_invalid_catalog_type" {
  enabled   = true
  ignorable = false
}

rule "google_biglake_iceberg_catalog_invalid_credential_mode" {
  enabled   = true
  ignorable = false
}

rule "google_biglake_table_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_bigquery_analytics_hub_data_exchange_invalid_discovery_type" {
  enabled   = true
  ignorable = false
}

rule "google_bigquery_analytics_hub_listing_invalid_discovery_type" {
  enabled   = true
  ignorable = false
}

rule "google_bigquery_datapolicy_data_policy_invalid_data_policy_type" {
  enabled   = true
  ignorable = false
}

rule "google_bigquery_routine_invalid_data_governance_type" {
  enabled   = true
  ignorable = false
}

rule "google_bigquery_routine_invalid_determinism_level" {
  enabled   = true
  ignorable = false
}

rule "google_bigquery_routine_invalid_language" {
  enabled   = true
  ignorable = false
}

rule "google_bigquery_routine_invalid_routine_type" {
  enabled   = true
  ignorable = false
}

rule "google_bigquery_routine_invalid_security_mode" {
  enabled   = true
  ignorable = false
}

rule "google_billing_budget_invalid_ownership_scope" {
  enabled   = true
  ignorable = false
}

rule "google_binary_authorization_policy_invalid_global_policy_evaluation_mode" {
  enabled   = true
  ignorable = false
}

rule "google_blockchain_node_engine_blockchain_nodes_invalid_blockchain_type" {
  enabled   = true
  ignorable = false
}

rule "google_certificate_manager_certificate_issuance_config_invalid_key_algorithm" {
  enabled   = true
  ignorable = false
}

rule "google_certificate_manager_dns_authorization_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_chronicle_big_query_export_invalid_big_query_export_package" {
  enabled   = true
  ignorable = false
}

rule "google_chronicle_case_close_definition_invalid_close_reason" {
  enabled   = true
  ignorable = false
}

rule "google_chronicle_case_tag_definition_invalid_comparison_type" {
  enabled   = true
  ignorable = false
}

rule "google_chronicle_case_tag_definition_invalid_match_criteria" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_asset_folder_feed_invalid_content_type" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_asset_organization_feed_invalid_content_type" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_asset_project_feed_invalid_content_type" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_identity_group_invalid_initial_group_config" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_ids_endpoint_invalid_severity" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_quotas_quota_adjuster_settings_invalid_enablement" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_quotas_quota_preference_invalid_ignore_safety_checks" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_run_v2_instance_invalid_encryption_key_revocation_action" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_run_v2_instance_invalid_ingress" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_run_v2_instance_invalid_launch_stage" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_run_v2_instance_invalid_restart_policy" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_run_v2_job_invalid_launch_stage" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_run_v2_service_invalid_ingress" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_run_v2_service_invalid_launch_stage" {
  enabled   = true
  ignorable = false
}

rule "google_cloud_run_v2_worker_pool_invalid_launch_stage" {
  enabled   = true
  ignorable = false
}

rule "google_cloudbuild_trigger_invalid_include_build_logs" {
  enabled   = true
  ignorable = false
}

rule "google_composer_environment_invalid_machine_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_address_invalid_address_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_address_invalid_ip_version" {
  enabled   = true
  ignorable = false
}

rule "google_compute_address_invalid_ipv6_endpoint_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_address_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_compute_address_invalid_network_tier" {
  enabled   = true
  ignorable = false
}

rule "google_compute_backend_bucket_invalid_compression_mode" {
  enabled   = true
  ignorable = false
}

rule "google_compute_backend_bucket_invalid_load_balancing_scheme" {
  enabled   = true
  ignorable = false
}

rule "google_compute_backend_bucket_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_compute_backend_bucket_signed_url_key_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_compute_backend_service_invalid_compression_mode" {
  enabled   = true
  ignorable = false
}

rule "google_compute_backend_service_invalid_external_managed_migration_state" {
  enabled   = true
  ignorable = false
}

rule "google_compute_backend_service_invalid_ip_address_selection_policy" {
  enabled   = true
  ignorable = false
}

rule "google_compute_backend_service_invalid_load_balancing_scheme" {
  enabled   = true
  ignorable = false
}

rule "google_compute_backend_service_invalid_locality_lb_policy" {
  enabled   = true
  ignorable = false
}

rule "google_compute_backend_service_invalid_protocol" {
  enabled   = true
  ignorable = false
}

rule "google_compute_backend_service_invalid_session_affinity" {
  enabled   = true
  ignorable = false
}

rule "google_compute_backend_service_signed_url_key_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_compute_cross_site_network_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_compute_external_vpn_gateway_invalid_redundancy_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_firewall_invalid_direction" {
  enabled   = true
  ignorable = false
}

rule "google_compute_firewall_policy_rule_invalid_direction" {
  enabled   = true
  ignorable = false
}

rule "google_compute_forwarding_rule_invalid_ip_protocol" {
  enabled   = true
  ignorable = false
}

rule "google_compute_forwarding_rule_invalid_ip_version" {
  enabled   = true
  ignorable = false
}

rule "google_compute_forwarding_rule_invalid_load_balancing_scheme" {
  enabled   = true
  ignorable = false
}

rule "google_compute_forwarding_rule_invalid_network_tier" {
  enabled   = true
  ignorable = false
}

rule "google_compute_global_address_invalid_address_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_global_address_invalid_ip_version" {
  enabled   = true
  ignorable = false
}

rule "google_compute_global_forwarding_rule_invalid_external_managed_backend_bucket_migration_state" {
  enabled   = true
  ignorable = false
}

rule "google_compute_global_forwarding_rule_invalid_ip_protocol" {
  enabled   = true
  ignorable = false
}

rule "google_compute_global_forwarding_rule_invalid_ip_version" {
  enabled   = true
  ignorable = false
}

rule "google_compute_global_forwarding_rule_invalid_load_balancing_scheme" {
  enabled   = true
  ignorable = false
}

rule "google_compute_global_forwarding_rule_invalid_network_tier" {
  enabled   = true
  ignorable = false
}

rule "google_compute_global_network_endpoint_group_invalid_network_endpoint_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_global_vm_extension_policy_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_compute_ha_vpn_gateway_invalid_gateway_ip_version" {
  enabled   = true
  ignorable = false
}

rule "google_compute_ha_vpn_gateway_invalid_stack_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_instance_invalid_machine_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_instance_template_invalid_machine_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_interconnect_attachment_group_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_compute_interconnect_attachment_invalid_bandwidth" {
  enabled   = true
  ignorable = false
}

rule "google_compute_interconnect_attachment_invalid_encryption" {
  enabled   = true
  ignorable = false
}

rule "google_compute_interconnect_attachment_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_compute_interconnect_attachment_invalid_stack_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_interconnect_attachment_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_interconnect_group_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_compute_interconnect_invalid_interconnect_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_interconnect_invalid_link_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_interconnect_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_compute_managed_ssl_certificate_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_network_attachment_invalid_connection_preference" {
  enabled   = true
  ignorable = false
}

rule "google_compute_network_endpoint_group_invalid_network_endpoint_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_network_firewall_policy_invalid_policy_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_network_firewall_policy_rule_invalid_direction" {
  enabled   = true
  ignorable = false
}

rule "google_compute_network_firewall_policy_rule_invalid_target_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_network_firewall_policy_with_rules_invalid_policy_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_network_invalid_network_firewall_policy_enforcement_order" {
  enabled   = true
  ignorable = false
}

rule "google_compute_node_template_invalid_cpu_overcommit_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_organization_security_policy_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_packet_mirroring_invalid_enable" {
  enabled   = true
  ignorable = false
}

rule "google_compute_preview_feature_invalid_activation_status" {
  enabled   = true
  ignorable = false
}

rule "google_compute_project_cloud_armor_tier_invalid_cloud_armor_tier" {
  enabled   = true
  ignorable = false
}

rule "google_compute_public_advertised_prefix_invalid_ipv6_access_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_public_advertised_prefix_invalid_pdp_scope" {
  enabled   = true
  ignorable = false
}

rule "google_compute_public_delegated_prefix_invalid_mode" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_backend_service_invalid_ip_address_selection_policy" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_backend_service_invalid_load_balancing_scheme" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_backend_service_invalid_locality_lb_policy" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_backend_service_invalid_protocol" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_backend_service_invalid_session_affinity" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_commitment_invalid_category" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_commitment_invalid_plan" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_health_aggregation_policy_invalid_policy_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_health_source_invalid_source_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_network_endpoint_group_invalid_network_endpoint_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_network_firewall_policy_invalid_policy_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_network_firewall_policy_rule_invalid_direction" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_network_firewall_policy_rule_invalid_target_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_network_firewall_policy_with_rules_invalid_policy_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_security_policy_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_ssl_policy_invalid_min_tls_version" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_ssl_policy_invalid_post_quantum_key_exchange" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_ssl_policy_invalid_profile" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_target_tcp_proxy_invalid_load_balancing_scheme" {
  enabled   = true
  ignorable = false
}

rule "google_compute_region_target_tcp_proxy_invalid_proxy_header" {
  enabled   = true
  ignorable = false
}

rule "google_compute_reservation_invalid_machine_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_resource_policy_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_compute_rollout_plan_invalid_location_scope" {
  enabled   = true
  ignorable = false
}

rule "google_compute_route_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_compute_router_named_set_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_router_nat_invalid_auto_network_tier" {
  enabled   = true
  ignorable = false
}

rule "google_compute_router_nat_invalid_nat_ip_allocate_option" {
  enabled   = true
  ignorable = false
}

rule "google_compute_router_nat_invalid_source_subnetwork_ip_ranges_to_nat" {
  enabled   = true
  ignorable = false
}

rule "google_compute_router_nat_invalid_source_subnetwork_ip_ranges_to_nat64" {
  enabled   = true
  ignorable = false
}

rule "google_compute_router_nat_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_router_route_policy_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_snapshot_invalid_snapshot_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_ssl_policy_invalid_min_tls_version" {
  enabled   = true
  ignorable = false
}

rule "google_compute_ssl_policy_invalid_post_quantum_key_exchange" {
  enabled   = true
  ignorable = false
}

rule "google_compute_ssl_policy_invalid_profile" {
  enabled   = true
  ignorable = false
}

rule "google_compute_storage_pool_invalid_capacity_provisioning_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_storage_pool_invalid_performance_provisioning_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_subnetwork_invalid_ipv6_access_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_subnetwork_invalid_resolve_subnet_mask" {
  enabled   = true
  ignorable = false
}

rule "google_compute_subnetwork_invalid_role" {
  enabled   = true
  ignorable = false
}

rule "google_compute_subnetwork_invalid_stack_type" {
  enabled   = true
  ignorable = false
}

rule "google_compute_target_https_proxy_invalid_quic_override" {
  enabled   = true
  ignorable = false
}

rule "google_compute_target_https_proxy_invalid_tls_early_data" {
  enabled   = true
  ignorable = false
}

rule "google_compute_target_instance_invalid_nat_policy" {
  enabled   = true
  ignorable = false
}

rule "google_compute_target_ssl_proxy_invalid_proxy_header" {
  enabled   = true
  ignorable = false
}

rule "google_compute_target_tcp_proxy_invalid_load_balancing_scheme" {
  enabled   = true
  ignorable = false
}

rule "google_compute_target_tcp_proxy_invalid_proxy_header" {
  enabled   = true
  ignorable = false
}

rule "google_compute_wire_group_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_config_deployment_invalid_quota_validation" {
  enabled   = true
  ignorable = false
}

rule "google_contact_center_insights_auto_labeling_rule_invalid_label_key_type" {
  enabled   = true
  ignorable = false
}

rule "google_container_cluster_invalid_machine_type" {
  enabled   = true
  ignorable = false
}

rule "google_container_node_pool_invalid_machine_type" {
  enabled   = true
  ignorable = false
}

rule "google_data_catalog_entry_group_invalid_entry_group_id" {
  enabled   = true
  ignorable = false
}

rule "google_data_catalog_entry_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_data_catalog_entry_invalid_user_specified_system" {
  enabled   = true
  ignorable = false
}

rule "google_data_catalog_entry_invalid_user_specified_type" {
  enabled   = true
  ignorable = false
}

rule "google_data_catalog_tag_template_invalid_tag_template_id" {
  enabled   = true
  ignorable = false
}

rule "google_data_fusion_instance_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_data_loss_prevention_discovery_config_invalid_status" {
  enabled   = true
  ignorable = false
}

rule "google_data_loss_prevention_job_trigger_invalid_status" {
  enabled   = true
  ignorable = false
}

rule "google_data_pipeline_pipeline_invalid_state" {
  enabled   = true
  ignorable = false
}

rule "google_data_pipeline_pipeline_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_database_migration_service_connection_profile_invalid_role" {
  enabled   = true
  ignorable = false
}

rule "google_database_migration_service_migration_job_invalid_desired_state" {
  enabled   = true
  ignorable = false
}

rule "google_database_migration_service_migration_job_invalid_dump_type" {
  enabled   = true
  ignorable = false
}

rule "google_database_migration_service_migration_job_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_dataflow_job_invalid_machine_type" {
  enabled   = true
  ignorable = false
}

rule "google_dataplex_aspect_type_invalid_data_classification" {
  enabled   = true
  ignorable = false
}

rule "google_dataproc_metastore_service_invalid_database_type" {
  enabled   = true
  ignorable = false
}

rule "google_dataproc_metastore_service_invalid_release_channel" {
  enabled   = true
  ignorable = false
}

rule "google_dataproc_metastore_service_invalid_tier" {
  enabled   = true
  ignorable = false
}

rule "google_deployment_manager_deployment_invalid_create_policy" {
  enabled   = true
  ignorable = false
}

rule "google_deployment_manager_deployment_invalid_delete_policy" {
  enabled   = true
  ignorable = false
}

rule "google_dialogflow_agent_invalid_api_version" {
  enabled   = true
  ignorable = false
}

rule "google_dialogflow_agent_invalid_match_mode" {
  enabled   = true
  ignorable = false
}

rule "google_dialogflow_agent_invalid_tier" {
  enabled   = true
  ignorable = false
}

rule "google_dialogflow_cx_entity_type_invalid_auto_expansion_mode" {
  enabled   = true
  ignorable = false
}

rule "google_dialogflow_cx_entity_type_invalid_kind" {
  enabled   = true
  ignorable = false
}

rule "google_dialogflow_cx_playbook_invalid_playbook_type" {
  enabled   = true
  ignorable = false
}

rule "google_dialogflow_cx_security_settings_invalid_redaction_scope" {
  enabled   = true
  ignorable = false
}

rule "google_dialogflow_cx_security_settings_invalid_redaction_strategy" {
  enabled   = true
  ignorable = false
}

rule "google_dialogflow_cx_security_settings_invalid_retention_strategy" {
  enabled   = true
  ignorable = false
}

rule "google_dialogflow_entity_type_invalid_kind" {
  enabled   = true
  ignorable = false
}

rule "google_dialogflow_generator_invalid_trigger_event" {
  enabled   = true
  ignorable = false
}

rule "google_dialogflow_intent_invalid_webhook_state" {
  enabled   = true
  ignorable = false
}

rule "google_discovery_engine_chat_engine_invalid_industry_vertical" {
  enabled   = true
  ignorable = false
}

rule "google_discovery_engine_control_invalid_solution_type" {
  enabled   = true
  ignorable = false
}

rule "google_discovery_engine_data_store_invalid_content_config" {
  enabled   = true
  ignorable = false
}

rule "google_discovery_engine_data_store_invalid_industry_vertical" {
  enabled   = true
  ignorable = false
}

rule "google_discovery_engine_license_config_invalid_subscription_term" {
  enabled   = true
  ignorable = false
}

rule "google_discovery_engine_license_config_invalid_subscription_tier" {
  enabled   = true
  ignorable = false
}

rule "google_discovery_engine_recommendation_engine_invalid_industry_vertical" {
  enabled   = true
  ignorable = false
}

rule "google_discovery_engine_search_engine_invalid_industry_vertical" {
  enabled   = true
  ignorable = false
}

rule "google_discovery_engine_target_site_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_dns_managed_zone_invalid_visibility" {
  enabled   = true
  ignorable = false
}

rule "google_document_ai_warehouse_location_invalid_access_control_mode" {
  enabled   = true
  ignorable = false
}

rule "google_document_ai_warehouse_location_invalid_database_type" {
  enabled   = true
  ignorable = false
}

rule "google_document_ai_warehouse_location_invalid_document_creator_default_role" {
  enabled   = true
  ignorable = false
}

rule "google_edgecontainer_cluster_invalid_release_channel" {
  enabled   = true
  ignorable = false
}

rule "google_filestore_instance_invalid_protocol" {
  enabled   = true
  ignorable = false
}

rule "google_firebase_app_check_resource_policy_invalid_enforcement_mode" {
  enabled   = true
  ignorable = false
}

rule "google_firebase_app_check_service_config_invalid_enforcement_mode" {
  enabled   = true
  ignorable = false
}

rule "google_firebase_app_hosting_backend_invalid_serving_locality" {
  enabled   = true
  ignorable = false
}

rule "google_firestore_database_invalid_app_engine_integration_mode" {
  enabled   = true
  ignorable = false
}

rule "google_firestore_database_invalid_concurrency_mode" {
  enabled   = true
  ignorable = false
}

rule "google_firestore_database_invalid_database_edition" {
  enabled   = true
  ignorable = false
}

rule "google_firestore_database_invalid_delete_protection_state" {
  enabled   = true
  ignorable = false
}

rule "google_firestore_database_invalid_firestore_data_access_mode" {
  enabled   = true
  ignorable = false
}

rule "google_firestore_database_invalid_mongodb_compatible_data_access_mode" {
  enabled   = true
  ignorable = false
}

rule "google_firestore_database_invalid_point_in_time_recovery_enablement" {
  enabled   = true
  ignorable = false
}

rule "google_firestore_database_invalid_realtime_updates_mode" {
  enabled   = true
  ignorable = false
}

rule "google_firestore_database_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_firestore_index_invalid_api_scope" {
  enabled   = true
  ignorable = false
}

rule "google_firestore_index_invalid_density" {
  enabled   = true
  ignorable = false
}

rule "google_firestore_index_invalid_query_scope" {
  enabled   = true
  ignorable = false
}

rule "google_gemini_code_tools_setting_binding_invalid_product" {
  enabled   = true
  ignorable = false
}

rule "google_gemini_gemini_gcp_enablement_setting_invalid_release_channel" {
  enabled   = true
  ignorable = false
}

rule "google_gemini_logging_setting_binding_invalid_product" {
  enabled   = true
  ignorable = false
}

rule "google_gemini_release_channel_setting_binding_invalid_product" {
  enabled   = true
  ignorable = false
}

rule "google_healthcare_fhir_store_invalid_complex_data_type_reference_parsing" {
  enabled   = true
  ignorable = false
}

rule "google_healthcare_fhir_store_invalid_version" {
  enabled   = true
  ignorable = false
}

rule "google_iam_workforce_pool_provider_invalid_scim_usage" {
  enabled   = true
  ignorable = false
}

rule "google_iam_workforce_pool_provider_key_invalid_use" {
  enabled   = true
  ignorable = false
}

rule "google_iam_workload_identity_pool_invalid_mode" {
  enabled   = true
  ignorable = false
}

rule "google_integration_connectors_connection_invalid_eventing_enablement_type" {
  enabled   = true
  ignorable = false
}

rule "google_integrations_auth_config_invalid_visibility" {
  enabled   = true
  ignorable = false
}

rule "google_kms_autokey_config_invalid_key_project_resolution_mode" {
  enabled   = true
  ignorable = false
}

rule "google_kms_crypto_key_version_invalid_state" {
  enabled   = true
  ignorable = false
}

rule "google_kms_ekm_connection_invalid_key_management_mode" {
  enabled   = true
  ignorable = false
}

rule "google_kms_key_ring_import_job_invalid_import_method" {
  enabled   = true
  ignorable = false
}

rule "google_kms_key_ring_import_job_invalid_protection_level" {
  enabled   = true
  ignorable = false
}

rule "google_kms_project_autokey_config_invalid_key_project_resolution_mode" {
  enabled   = true
  ignorable = false
}

rule "google_logging_saved_query_invalid_visibility" {
  enabled   = true
  ignorable = false
}

rule "google_looker_instance_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_looker_instance_invalid_platform_edition" {
  enabled   = true
  ignorable = false
}

rule "google_memcache_instance_invalid_memcache_version" {
  enabled   = true
  ignorable = false
}

rule "google_memorystore_instance_invalid_mode" {
  enabled   = true
  ignorable = false
}

rule "google_memorystore_instance_invalid_server_ca_mode" {
  enabled   = true
  ignorable = false
}

rule "google_monitoring_alert_policy_invalid_combiner" {
  enabled   = true
  ignorable = false
}

rule "google_monitoring_alert_policy_invalid_severity" {
  enabled   = true
  ignorable = false
}

rule "google_monitoring_custom_service_invalid_service_id" {
  enabled   = true
  ignorable = false
}

rule "google_monitoring_metric_descriptor_invalid_launch_stage" {
  enabled   = true
  ignorable = false
}

rule "google_monitoring_metric_descriptor_invalid_metric_kind" {
  enabled   = true
  ignorable = false
}

rule "google_monitoring_metric_descriptor_invalid_value_type" {
  enabled   = true
  ignorable = false
}

rule "google_monitoring_slo_invalid_calendar_period" {
  enabled   = true
  ignorable = false
}

rule "google_monitoring_slo_invalid_slo_id" {
  enabled   = true
  ignorable = false
}

rule "google_monitoring_uptime_check_config_invalid_checker_type" {
  enabled   = true
  ignorable = false
}

rule "google_netapp_backup_vault_invalid_backup_vault_type" {
  enabled   = true
  ignorable = false
}

rule "google_netapp_host_group_invalid_os_type" {
  enabled   = true
  ignorable = false
}

rule "google_netapp_host_group_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_netapp_storage_pool_invalid_mode" {
  enabled   = true
  ignorable = false
}

rule "google_netapp_storage_pool_invalid_qos_type" {
  enabled   = true
  ignorable = false
}

rule "google_netapp_storage_pool_invalid_scale_type" {
  enabled   = true
  ignorable = false
}

rule "google_netapp_storage_pool_invalid_service_level" {
  enabled   = true
  ignorable = false
}

rule "google_netapp_storage_pool_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_netapp_volume_invalid_security_style" {
  enabled   = true
  ignorable = false
}

rule "google_netapp_volume_quota_rule_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_netapp_volume_replication_invalid_replication_schedule" {
  enabled   = true
  ignorable = false
}

rule "google_network_connectivity_gateway_advertised_route_invalid_recipient" {
  enabled   = true
  ignorable = false
}

rule "google_network_connectivity_group_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_network_connectivity_hub_invalid_policy_mode" {
  enabled   = true
  ignorable = false
}

rule "google_network_connectivity_hub_invalid_preset_topology" {
  enabled   = true
  ignorable = false
}

rule "google_network_connectivity_internal_range_invalid_peering" {
  enabled   = true
  ignorable = false
}

rule "google_network_connectivity_internal_range_invalid_usage" {
  enabled   = true
  ignorable = false
}

rule "google_network_connectivity_policy_based_route_invalid_next_hop_other_routes" {
  enabled   = true
  ignorable = false
}

rule "google_network_connectivity_regional_endpoint_invalid_access_type" {
  enabled   = true
  ignorable = false
}

rule "google_network_connectivity_transport_invalid_stack_type" {
  enabled   = true
  ignorable = false
}

rule "google_network_management_organization_vpc_flow_logs_config_invalid_cross_project_metadata" {
  enabled   = true
  ignorable = false
}

rule "google_network_security_address_group_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_network_security_authz_policy_invalid_action" {
  enabled   = true
  ignorable = false
}

rule "google_network_security_authz_policy_invalid_policy_profile" {
  enabled   = true
  ignorable = false
}

rule "google_network_security_backend_authentication_config_invalid_well_known_roots" {
  enabled   = true
  ignorable = false
}

rule "google_network_security_gateway_security_policy_rule_invalid_basic_profile" {
  enabled   = true
  ignorable = false
}

rule "google_network_security_security_profile_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_network_security_tls_inspection_policy_invalid_min_tls_version" {
  enabled   = true
  ignorable = false
}

rule "google_network_security_tls_inspection_policy_invalid_tls_feature_profile" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_agent_connectivity_template_invalid_access_path" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_authz_extension_invalid_load_balancing_scheme" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_authz_extension_invalid_wire_format" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_edge_cache_origin_invalid_protocol" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_endpoint_policy_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_gateway_invalid_envoy_headers" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_gateway_invalid_ip_version" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_gateway_invalid_routing_mode" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_gateway_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_grpc_route_invalid_location" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_lb_edge_extension_invalid_load_balancing_scheme" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_lb_route_extension_invalid_load_balancing_scheme" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_lb_traffic_extension_invalid_load_balancing_scheme" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_mesh_invalid_location" {
  enabled   = true
  ignorable = false
}

rule "google_network_services_service_lb_policies_invalid_load_balancing_algorithm" {
  enabled   = true
  ignorable = false
}

rule "google_org_policy_custom_constraint_invalid_action_type" {
  enabled   = true
  ignorable = false
}

rule "google_os_config_patch_deployment_invalid_patch_deployment_id" {
  enabled   = true
  ignorable = false
}

rule "google_parameter_manager_parameter_invalid_format" {
  enabled   = true
  ignorable = false
}

rule "google_parameter_manager_regional_parameter_invalid_format" {
  enabled   = true
  ignorable = false
}

rule "google_privateca_ca_pool_invalid_tier" {
  enabled   = true
  ignorable = false
}

rule "google_privateca_certificate_authority_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_project_iam_audit_config_invalid_member" {
  enabled   = true
  ignorable = false
}

rule "google_project_iam_binding_invalid_member" {
  enabled   = true
  ignorable = false
}

rule "google_project_iam_member_invalid_member" {
  enabled   = true
  ignorable = false
}

rule "google_project_iam_policy_invalid_member" {
  enabled   = true
  ignorable = false
}

rule "google_pubsub_schema_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_pubsub_subscription_invalid_filter" {
  enabled   = true
  ignorable = false
}

rule "google_redis_cluster_invalid_authorization_mode" {
  enabled   = true
  ignorable = false
}

rule "google_redis_cluster_invalid_node_type" {
  enabled   = true
  ignorable = false
}

rule "google_redis_cluster_invalid_server_ca_mode" {
  enabled   = true
  ignorable = false
}

rule "google_redis_cluster_invalid_transit_encryption_mode" {
  enabled   = true
  ignorable = false
}

rule "google_redis_instance_invalid_connect_mode" {
  enabled   = true
  ignorable = false
}

rule "google_redis_instance_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_redis_instance_invalid_read_replicas_mode" {
  enabled   = true
  ignorable = false
}

rule "google_redis_instance_invalid_tier" {
  enabled   = true
  ignorable = false
}

rule "google_redis_instance_invalid_transit_encryption_mode" {
  enabled   = true
  ignorable = false
}

rule "google_resource_manager_capability_config_invalid_parent" {
  enabled   = true
  ignorable = false
}

rule "google_scc_event_threat_detection_custom_module_invalid_enablement_state" {
  enabled   = true
  ignorable = false
}

rule "google_scc_folder_custom_module_invalid_enablement_state" {
  enabled   = true
  ignorable = false
}

rule "google_scc_management_folder_security_health_analytics_custom_module_invalid_enablement_state" {
  enabled   = true
  ignorable = false
}

rule "google_scc_management_organization_event_threat_detection_custom_module_invalid_enablement_state" {
  enabled   = true
  ignorable = false
}

rule "google_scc_management_organization_security_health_analytics_custom_module_invalid_enablement_state" {
  enabled   = true
  ignorable = false
}

rule "google_scc_management_project_security_health_analytics_custom_module_invalid_enablement_state" {
  enabled   = true
  ignorable = false
}

rule "google_scc_mute_config_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_scc_organization_custom_module_invalid_enablement_state" {
  enabled   = true
  ignorable = false
}

rule "google_scc_project_custom_module_invalid_enablement_state" {
  enabled   = true
  ignorable = false
}

rule "google_scc_source_invalid_display_name" {
  enabled   = true
  ignorable = false
}

rule "google_scc_v2_organization_source_invalid_display_name" {
  enabled   = true
  ignorable = false
}

rule "google_securityposture_posture_invalid_state" {
  enabled   = true
  ignorable = false
}

rule "google_site_verification_web_resource_invalid_verification_method" {
  enabled   = true
  ignorable = false
}

rule "google_spanner_backup_schedule_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_spanner_database_invalid_database_dialect" {
  enabled   = true
  ignorable = false
}

rule "google_spanner_database_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_spanner_instance_invalid_default_backup_schedule_type" {
  enabled   = true
  ignorable = false
}

rule "google_spanner_instance_invalid_edition" {
  enabled   = true
  ignorable = false
}

rule "google_spanner_instance_invalid_instance_type" {
  enabled   = true
  ignorable = false
}

rule "google_spanner_instance_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_spanner_instance_partition_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_storage_anywhere_cache_invalid_admission_policy" {
  enabled   = true
  ignorable = false
}

rule "google_storage_batch_operations_job_invalid_job_id" {
  enabled   = true
  ignorable = false
}

rule "google_storage_bucket_access_control_invalid_role" {
  enabled   = true
  ignorable = false
}

rule "google_storage_default_object_access_control_invalid_role" {
  enabled   = true
  ignorable = false
}

rule "google_storage_folder_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_storage_ftp_server_invalid_access_type" {
  enabled   = true
  ignorable = false
}

rule "google_storage_ftp_server_invalid_server_id" {
  enabled   = true
  ignorable = false
}

rule "google_storage_hmac_key_invalid_state" {
  enabled   = true
  ignorable = false
}

rule "google_storage_managed_folder_invalid_name" {
  enabled   = true
  ignorable = false
}

rule "google_storage_object_access_control_invalid_role" {
  enabled   = true
  ignorable = false
}

rule "google_tags_tag_key_invalid_purpose" {
  enabled   = true
  ignorable = false
}

rule "google_vector_search_index_invalid_distance_metric" {
  enabled   = true
  ignorable = false
}

rule "google_vmwareengine_external_access_rule_invalid_action" {
  enabled   = true
  ignorable = false
}

rule "google_vmwareengine_network_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_vmwareengine_network_peering_invalid_peer_network_type" {
  enabled   = true
  ignorable = false
}

rule "google_vmwareengine_private_cloud_invalid_type" {
  enabled   = true
  ignorable = false
}

rule "google_workflows_workflow_invalid_call_log_level" {
  enabled   = true
  ignorable = false
}

rule "google_workflows_workflow_invalid_execution_history_level" {
  enabled   = true
  ignorable = false
}
