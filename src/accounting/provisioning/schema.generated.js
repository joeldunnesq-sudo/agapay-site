// Generated from src/accounting/provisioning/schema.generated.ts by npm run build:server. Do not edit.
import sql0 from '../../../accounting-migrations/0001_accounting_database_foundation.sql';
import sql1 from '../../../accounting-migrations/0002_core_ledger.sql';
import sql2 from '../../../accounting-migrations/0003_phase2a_setup_configuration.sql';
import sql3 from '../../../accounting-migrations/0004_phase2b_manual_ledger.sql';
import sql4 from '../../../accounting-migrations/0005_phase2c_reporting_indexes.sql';
import sql5 from '../../../accounting-migrations/0006_phase2d_give_stripe_integration.sql';
import sql6 from '../../../accounting-migrations/0007_phase2e_bank_reconciliation.sql';
import sql7 from '../../../accounting-migrations/0008_phase3a_accounts_payable.sql';
import sql8 from '../../../accounting-migrations/0009_phase3b_budgeting.sql';
import sql9 from '../../../accounting-migrations/0010_phase3c_commerce_accounting.sql';
import sql10 from '../../../accounting-migrations/0011_phase3d_closing_and_audit.sql';
import sql11 from '../../../accounting-migrations/0012_phase3e_production_hardening.sql';
import sql12 from '../../../accounting-migrations/0013_phase_h_check_printing.sql';
import sql13 from '../../../accounting-migrations/0014_phase_g_query_indexes.sql';
import sql14 from '../../../accounting-migrations/0015_agapay_fee_expense.sql';
import sql15 from '../../../accounting-migrations/0016_expense_account_groups.sql';
import sql16 from '../../../accounting-migrations/0017_recurring_transactions.sql';
import sql17 from '../../../accounting-migrations/0018_giving_fund_catalog.sql';
import sql18 from '../../../accounting-migrations/0019_phase_l_attachments.sql';
import sql19 from '../../../accounting-migrations/0020_phase_m_payment_runs.sql';
import sql20 from '../../../accounting-migrations/0021_phase_n_cash_flow_classification.sql';
import sql21 from '../../../accounting-migrations/0022_pledge_comparison_account.sql';
import sql22 from '../../../accounting-migrations/0023_migration_import_sessions.sql';
import sql23 from '../../../accounting-migrations/0024_recurring_vendor_bills.sql';
import sql24 from '../../../accounting-migrations/0025_in_kind_contributions_account.sql';
import sql25 from '../../../accounting-migrations/0026_service_subscription_costs.sql';
import sql26 from '../../../accounting-migrations/0027_fixed_assets.sql';
import sql27 from '../../../accounting-migrations/0028_asset_opening_corrections.sql';
import sql28 from '../../../accounting-migrations/0029_reporting_dimensions.sql';
import sql29 from '../../../accounting-migrations/0030_council_report_packages.sql';
import sql30 from '../../../accounting-migrations/0031_onboarding_reviews.sql';
import sql31 from '../../../accounting-migrations/0032_commerce_listing_attribution.sql';
const provisioningMigrations = [
  {
    name: '0001_accounting_database_foundation.sql',
    sha256: '2dd980d1cffdce1897b6d59268d5de3b2dd24b988417d58f1b1ebb1771d8b95b',
    sql: sql0,
  },
  {
    name: '0002_core_ledger.sql',
    sha256: 'e4230b127331afa52e06b5280d6a4621af57955006bc30e53f6674c2fd3f2d9e',
    sql: sql1,
  },
  {
    name: '0003_phase2a_setup_configuration.sql',
    sha256: '95477de3b81e37759764acb7d0f6229bf35114e246a71181a6f1609302eb452b',
    sql: sql2,
  },
  {
    name: '0004_phase2b_manual_ledger.sql',
    sha256: '7a8d225a81b9ac70d4800bedcba17ecb42c6ae2f8e490a4030e5c6052ff67245',
    sql: sql3,
  },
  {
    name: '0005_phase2c_reporting_indexes.sql',
    sha256: '7fadb8aa23a983c148e45fa409b82cafdbd356e2a1874e94768e3b46547c9a97',
    sql: sql4,
  },
  {
    name: '0006_phase2d_give_stripe_integration.sql',
    sha256: '6fb2ce0d1fa37e54f5c1e99917207c677722b350b619fe49d138e88524d2d681',
    sql: sql5,
  },
  {
    name: '0007_phase2e_bank_reconciliation.sql',
    sha256: '8307ad139e8e8c20d64f67bbe0f06a3161fdd784d99fbddba1d8990b8f0def40',
    sql: sql6,
  },
  {
    name: '0008_phase3a_accounts_payable.sql',
    sha256: '2027d62e59486c16302c0705023a090868abde12edb096b5c1bfd09c9bb0dda5',
    sql: sql7,
  },
  {
    name: '0009_phase3b_budgeting.sql',
    sha256: '9272a069285580efcb654d2133822eb86ab8468d4ad1d1248e6e6fd08a6ea7e2',
    sql: sql8,
  },
  {
    name: '0010_phase3c_commerce_accounting.sql',
    sha256: '143e9dd5b17496126154065d4054f68caf78de82e28d01cd9a3675e2e9af895d',
    sql: sql9,
  },
  {
    name: '0011_phase3d_closing_and_audit.sql',
    sha256: '8f72c12befb525f0a8083f6992aeed5f3717480306a9f3fd44261b8d83d3b949',
    sql: sql10,
  },
  {
    name: '0012_phase3e_production_hardening.sql',
    sha256: '21e24f837ad1010a4f883f4ddb27ce5349b0809262175e86c487b0567b788125',
    sql: sql11,
  },
  {
    name: '0013_phase_h_check_printing.sql',
    sha256: '982c76cc80d35ba594658bcf1dbcf7fc6b243f1b71ac52fab56b9c7e5a19f2fb',
    sql: sql12,
  },
  {
    name: '0014_phase_g_query_indexes.sql',
    sha256: '4f3c080126a8d1f2aab1f7ffb587caaebda6d96e50735de6efee11bc3d95aba6',
    sql: sql13,
  },
  {
    name: '0015_agapay_fee_expense.sql',
    sha256: 'd62de36e8a0350b28b2a500fe5a64300fb8d8a13aafcea8c5103222fdb55324a',
    sql: sql14,
  },
  {
    name: '0016_expense_account_groups.sql',
    sha256: '240f9250a5c0f3704cdbd3a209bcda1e71333457826805a6e7e222c0ab35dcad',
    sql: sql15,
  },
  {
    name: '0017_recurring_transactions.sql',
    sha256: 'b1aafe1adef1d648389c3affc647acf1ff9cf91b4d69fe55e9ead1bfc4d6ac71',
    sql: sql16,
  },
  {
    name: '0018_giving_fund_catalog.sql',
    sha256: '8e930fd8da06df1e6c0dfeb6583bd93bd2ee49e170a63437505d241e433a1448',
    sql: sql17,
  },
  {
    name: '0019_phase_l_attachments.sql',
    sha256: 'c4b0c399912670c3b90631490e3f6dfae6b289ab0dc391db40f82988828e742b',
    sql: sql18,
  },
  {
    name: '0020_phase_m_payment_runs.sql',
    sha256: 'b687afde9c53d3538bb1d8f7d526448bb13dd2e9a33101ebc07b369723be5656',
    sql: sql19,
  },
  {
    name: '0021_phase_n_cash_flow_classification.sql',
    sha256: '56b50449940f6aaa6b89d7f0daeb6611c79ad2707996c5a5f8f0dcdf6abb3cb1',
    sql: sql20,
  },
  {
    name: '0022_pledge_comparison_account.sql',
    sha256: '45dcfcc19d4a35c499c2a2adf4d513bf4b610578611ec7efae83e501c01978c1',
    sql: sql21,
  },
  {
    name: '0023_migration_import_sessions.sql',
    sha256: 'a6bade97274e7b366a70d21bdc743623e15f24a1fca6f75c3fa5bd0cc6437e0b',
    sql: sql22,
  },
  {
    name: '0024_recurring_vendor_bills.sql',
    sha256: '172ad76ec5c2950488e10de26a2a8e7d32ab265c9c4d3bff76b7a62f9ebf47f8',
    sql: sql23,
  },
  {
    name: '0025_in_kind_contributions_account.sql',
    sha256: '31bd9e298f74f962411819caa8fc3ba3bae90f56efe57b26dcbe337a92666f68',
    sql: sql24,
  },
  {
    name: '0026_service_subscription_costs.sql',
    sha256: 'c5e730d7719c95f87af7c0aed81268a6b428c5734f4af4e9fa5be8f361608631',
    sql: sql25,
  },
  {
    name: '0027_fixed_assets.sql',
    sha256: 'feaebfb0d9f7127a52b685a22f8c417df51c7488b2cdcdc156360a4545e6692a',
    sql: sql26,
  },
  {
    name: '0028_asset_opening_corrections.sql',
    sha256: '1b29d901a62607a25de6062a955034dea0f1c2ab2dedadc48904ebc69138d4e7',
    sql: sql27,
  },
  {
    name: '0029_reporting_dimensions.sql',
    sha256: '3cc745150d8a6296264dcc71c57aae38dde7095d803890a70a85a3226bc56ac9',
    sql: sql28,
  },
  {
    name: '0030_council_report_packages.sql',
    sha256: 'd794dd5040088f845cec28a0b8e92f476efb8481a7503514fbc3a87e96418e88',
    sql: sql29,
  },
  {
    name: '0031_onboarding_reviews.sql',
    sha256: 'c25fbfd69b601a17fff22aade376a57e015dd58aec83dee19c909d2e11787a61',
    sql: sql30,
  },
  {
    name: '0032_commerce_listing_attribution.sql',
    sha256: '65516d0234915685c6358cb37c4cfdf714101193681a77b4f433aa1a84b78295',
    sql: sql31,
  },
];
export { provisioningMigrations };
