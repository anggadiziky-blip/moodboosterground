// Seeds kpi_definitions from KPI_Breakdown_MBG_Cafe.xlsx (core KPI + monthly dashboard fields)
const db = require('./index');

const rows = [
  // -------- General Manager: core (weighted) KPI --------
  ['general_manager','Revenue',0.20,'≥15% YoY / sesuai budget','core',1],
  ['general_manager','Gross Profit',0.20,'≥15%','core',2],
  ['general_manager','Net Profit',0.10,'Sesuai target','core',3],
  ['general_manager','Customer (Google Review)',0.10,'≥4.7 Google Review','core',4],
  ['general_manager','Average Spend',0.10,'≤30%','core',5],
  ['general_manager','Food Cost',0.10,'≤20% dari revenue','core',6],
  ['general_manager','Beverage Cost',0.10,'≥90%','core',7],
  ['general_manager','Project Completion',0.05,'Tepat waktu','core',8],
  ['general_manager','Employee Turnover',0.05,'<5% per bulan','core',9],
  // General Manager: monthly dashboard fields (no target, filled manually every month)
  ['general_manager','Revenue',null,null,'monthly',1],
  ['general_manager','Profit',null,null,'monthly',2],
  ['general_manager','Cash Flow',null,null,'monthly',3],
  ['general_manager','Customer Growth',null,null,'monthly',4],
  ['general_manager','Repeat Customer',null,null,'monthly',5],
  ['general_manager','Average Spending',null,null,'monthly',6],
  ['general_manager','Food Cost',null,null,'monthly',7],
  ['general_manager','Beverage Cost',null,null,'monthly',8],
  ['general_manager','Labor Cost',null,null,'monthly',9],
  ['general_manager','Google Rating',null,null,'monthly',10],
  ['general_manager','NPS (Net Promoter Score)',null,null,'monthly',11],

  // -------- Finance: core (weighted) KPI --------
  ['finance','Cash Flow',0.20,'Positif setiap bulan','core',1],
  ['finance','Ketepatan Laporan Keuangan',0.15,'100% tepat waktu','core',2],
  ['finance','Collection Piutang',0.10,'>95%','core',3],
  ['finance','Budget Variance',0.15,'Maks. ±5%','core',4],
  ['finance','Inventory Accuracy',0.15,'≥98%','core',5],
  ['finance','Gross Profit Monitoring',0.10,'Sesuai target','core',6],
  ['finance','Audit Compliance',0.10,'100%','core',7],
  ['finance','Cost Saving',0.05,'Minimal 3%','core',8],
  ['finance','Tax Compliance',0.10,'100% tepat waktu','core',9],
  // Finance: monthly dashboard fields
  ['finance','Revenue',null,null,'monthly',1],
  ['finance','Gross Profit',null,null,'monthly',2],
  ['finance','Net Profit',null,null,'monthly',3],
  ['finance','Cash Position',null,null,'monthly',4],
  ['finance','Operating Expense',null,null,'monthly',5],
  ['finance','COGS',null,null,'monthly',6],
  ['finance','Inventory Value',null,null,'monthly',7],
  ['finance','Outstanding Payable',null,null,'monthly',8],
  ['finance','Outstanding Receivable',null,null,'monthly',9],
  ['finance','Budget vs Actual',null,null,'monthly',10],

  // -------- Marketing: core (weighted) KPI --------
  ['marketing','Customer Growth',0.20,'≥15%','core',1],
  ['marketing','Revenue Contribution',0.20,'Sesuai target','core',2],
  ['marketing','ROI Marketing',0.15,'>300%','core',3],
  ['marketing','Social Media Engagement',0.10,'≥8%','core',4],
  ['marketing','Reach & Impression',0.10,'Sesuai campaign','core',5],
  ['marketing','Event Performance',0.10,'Target visitor tercapai','core',6],
  ['marketing','Membership Growth',0.05,'≥300 member/bulan','core',7],
  ['marketing','Google Review',0.05,'≥100 review baru','core',8],
  ['marketing','Partnership',0.05,'≥2 kolaborasi/bulan','core',9],
  // Marketing: monthly dashboard fields
  ['marketing','Followers Growth',null,null,'monthly',1],
  ['marketing','Reach',null,null,'monthly',2],
  ['marketing','Engagement Rate',null,null,'monthly',3],
  ['marketing','Website Click',null,null,'monthly',4],
  ['marketing','Voucher Redemption',null,null,'monthly',5],
  ['marketing','Event Attendance',null,null,'monthly',6],
  ['marketing','New Customer',null,null,'monthly',7],
  ['marketing','Repeat Customer',null,null,'monthly',8],
  ['marketing','Customer Acquisition Cost (CAC)',null,null,'monthly',9],
  ['marketing','Return on Ad Spend (ROAS)',null,null,'monthly',10],
];

const insert = db.prepare(`INSERT INTO kpi_definitions (role, kpi_name, weight, target, category, sort_order) VALUES (?,?,?,?,?,?)`);
const existing = db.prepare(`SELECT COUNT(*) AS c FROM kpi_definitions`).get();

if (existing.c > 0) {
  console.log('kpi_definitions already seeded (' + existing.c + ' rows). Skipping. Delete moodboosterground.db to reseed.');
} else {
  const insertMany = db.transaction((rows) => {
    for (const r of rows) insert.run(...r);
  });
  insertMany(rows);
  console.log('Seeded ' + rows.length + ' KPI definitions (General Manager, Finance, Marketing).');
}
