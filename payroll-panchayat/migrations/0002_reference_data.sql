-- Reference data. Everything here is editable from the admin screens; these are
-- starting points, not Outskill policy. Departments are generic placeholders.

INSERT INTO roles (key, name, description) VALUES
 ('employee', 'Employee', 'Raises and tracks their own payroll tickets'),
 ('hr', 'People Partner / HR Executive', 'Works tickets in the assigned locations'),
 ('finance', 'Finance / Payroll Administrator', 'Validates payroll and records corrections on tickets shared with Finance'),
 ('admin', 'CHRO / Super Admin', 'Everything, including analytics, settings, users and audit');

INSERT INTO permissions (key, description) VALUES
 ('ticket.create', 'Raise a payroll ticket'),
 ('ticket.view_own', 'View own tickets'),
 ('ticket.respond_own', 'Comment on, accept, dispute or reopen own tickets'),
 ('feedback.submit', 'Rate a resolved ticket'),
 ('appointment.book', 'Book a Payroll Panchayat slot'),
 ('ticket.view_scope', 'View tickets in assigned locations'),
 ('ticket.view_finance', 'View tickets shared with Finance'),
 ('ticket.work', 'Update status, fields and employee-facing replies'),
 ('ticket.internal_note', 'Read and write confidential internal notes'),
 ('ticket.assign', 'Assign, categorise and escalate tickets'),
 ('adjustment.manage', 'Record discrepancies and payment corrections'),
 ('appointment.manage', 'Create sessions and manage bookings'),
 ('export.run', 'Export authorised ticket reports'),
 ('analytics.view', 'Organisation-wide analytics and executive report'),
 ('admin.users', 'Import the roster, manage users and roles'),
 ('admin.config', 'Categories, SLA rules, holidays, routing, settings'),
 ('kb.edit', 'Write knowledge base drafts'),
 ('kb.publish', 'Approve and publish knowledge base articles'),
 ('audit.view', 'Review audit logs');

INSERT INTO role_permissions (role_key, permission_key) VALUES
 ('employee','ticket.create'), ('employee','ticket.view_own'), ('employee','ticket.respond_own'), ('employee','feedback.submit'), ('employee','appointment.book'),
 ('hr','ticket.view_scope'), ('hr','ticket.work'), ('hr','ticket.internal_note'), ('hr','ticket.assign'), ('hr','adjustment.manage'), ('hr','appointment.manage'), ('hr','export.run'), ('hr','kb.edit'),
 ('finance','ticket.view_finance'), ('finance','ticket.work'), ('finance','ticket.internal_note'), ('finance','adjustment.manage'),
 ('admin','ticket.view_scope'), ('admin','ticket.view_finance'), ('admin','ticket.work'), ('admin','ticket.internal_note'), ('admin','ticket.assign'),
 ('admin','adjustment.manage'), ('admin','appointment.manage'), ('admin','export.run'), ('admin','analytics.view'), ('admin','admin.users'),
 ('admin','admin.config'), ('admin','kb.edit'), ('admin','kb.publish'), ('admin','audit.view');

INSERT INTO locations (id, code, name, sort_order) VALUES
 (1, 'BLR', 'Bengaluru', 10), (2, 'HYD', 'Hyderabad', 20), (3, 'BBSR', 'Bhubaneswar', 30), (4, 'OTH', 'Remote / Others', 40);

INSERT INTO departments (name, sort_order) VALUES
 ('Sales', 10), ('Inside Sales', 20), ('Marketing', 30), ('Product', 40), ('Technology', 50), ('Operations', 60),
 ('Learning & Content', 70), ('Customer Success', 80), ('Finance', 90), ('People & Culture', 100), ('Leadership', 110), ('Other', 120);

INSERT INTO ticket_categories (id, code, name, description, default_priority, is_fnf, sort_order) VALUES
 (1, 'A', 'Salary and Payslip', 'Salary credit, amount, payslip and salary structure', 'P2', 0, 10),
 (2, 'B', 'Attendance and Leave', 'Loss of pay, attendance deductions, leave adjustments', 'P3', 0, 20),
 (3, 'C', 'Statutory Contributions', 'PF, ESI, Professional Tax, gratuity and other statutory deductions', 'P3', 0, 30),
 (4, 'D', 'Income Tax and TDS', 'TDS, tax regime, investment declarations and Form 16', 'P3', 0, 40),
 (5, 'E', 'Incentives and Variable Pay', 'Sales and performance incentives, variable pay and bonuses', 'P3', 0, 50),
 (6, 'F', 'Reimbursements and Benefits', 'Travel and business expenses, insurance deductions, benefits', 'P3', 0, 60),
 (7, 'G', 'Salary Adjustments', 'Revisions, arrears, bonuses, recoveries and advances', 'P3', 0, 70),
 (8, 'H', 'Full and Final Settlement', 'Settlement after exit, leave encashment, notice recovery', 'P2', 1, 80),
 (9, 'I', 'Others', 'Anything else about payroll', 'P4', 0, 90);

INSERT INTO ticket_subcategories (category_id, name, default_priority, asks_unpaid, sort_order) VALUES
 (1, 'Salary not credited', 'P1', 1, 10), (1, 'Incorrect salary amount', 'P2', 0, 20), (1, 'Partial salary credit', 'P2', 1, 30),
 (1, 'Payslip not available', 'P3', 0, 40), (1, 'Incorrect payslip', 'P3', 0, 50), (1, 'CTC versus take-home clarification', 'P4', 0, 60),
 (1, 'Salary structure clarification', 'P4', 0, 70), (1, 'Salary hold', 'P2', 0, 80),
 (2, 'Loss of Pay (LOP)', 'P3', 0, 10), (2, 'Incorrect attendance deduction', 'P3', 0, 20), (2, 'Missed biometric punch', 'P3', 0, 30),
 (2, 'Attendance regularisation', 'P3', 0, 40), (2, 'Leave adjustment', 'P3', 0, 50), (2, 'Incorrect working days calculation', 'P3', 0, 60),
 (2, 'Unauthorised absence discrepancy', 'P3', 0, 70),
 (3, 'Provident Fund (PF)', 'P3', 0, 10), (3, 'Employer PF contribution', 'P3', 0, 20), (3, 'Employee PF contribution', 'P3', 0, 30),
 (3, 'UAN-related query', 'P4', 0, 40), (3, 'ESI', 'P3', 0, 50), (3, 'Professional Tax', 'P3', 0, 60), (3, 'Gratuity', 'P3', 0, 70),
 (3, 'Other statutory deductions', 'P3', 0, 80),
 (4, 'Incorrect TDS deduction', 'P2', 0, 10), (4, 'Tax regime clarification', 'P4', 0, 20), (4, 'Investment declaration', 'P4', 0, 30),
 (4, 'Investment proof submission', 'P4', 0, 40), (4, 'Form 16', 'P3', 0, 50), (4, 'Tax computation', 'P3', 0, 60),
 (4, 'Previous employer income', 'P3', 0, 70), (4, 'Excess tax deduction', 'P2', 0, 80),
 (5, 'Sales incentive', 'P3', 0, 10), (5, 'Performance incentive', 'P3', 0, 20), (5, 'Variable pay', 'P3', 0, 30),
 (5, 'Quarterly incentive', 'P3', 0, 40), (5, 'Annual bonus', 'P3', 0, 50), (5, 'Referral bonus', 'P3', 0, 60),
 (5, 'Incentive calculation discrepancy', 'P3', 0, 70), (5, 'Pending incentive payment', 'P3', 0, 80),
 (6, 'Travel reimbursement', 'P3', 0, 10), (6, 'Business expense reimbursement', 'P3', 0, 20), (6, 'Pending reimbursement', 'P3', 0, 30),
 (6, 'Incorrect reimbursement', 'P3', 0, 40), (6, 'Insurance-related deduction', 'P3', 0, 50), (6, 'Employee benefits', 'P4', 0, 60),
 (7, 'Salary revision', 'P3', 0, 10), (7, 'Arrears', 'P3', 0, 20), (7, 'Joining bonus', 'P3', 0, 30), (7, 'Retention bonus', 'P3', 0, 40),
 (7, 'Recovery', 'P2', 0, 50), (7, 'Salary advance adjustment', 'P3', 0, 60), (7, 'Other payroll adjustments', 'P3', 0, 70),
 (8, 'Pending F&F', 'P2', 0, 10), (8, 'Incorrect F&F calculation', 'P2', 0, 20), (8, 'Leave encashment', 'P3', 0, 30),
 (8, 'Notice period recovery', 'P3', 0, 40), (8, 'Gratuity settlement', 'P3', 0, 50), (8, 'Pending incentive during exit', 'P3', 0, 60),
 (8, 'Other settlement-related queries', 'P3', 0, 70),
 (9, 'General payroll clarification', 'P4', 0, 10), (9, 'Payroll policy clarification', 'P4', 0, 20), (9, 'Other payroll-related issue', 'P3', 0, 30);

INSERT INTO sla_policies (priority, label, example, ack_value, ack_unit, resolution_value, resolution_unit, updated_at) VALUES
 ('P1', 'Critical', 'Salary not credited', 2, 'hours', 1, 'days', 0),
 ('P2', 'High', 'Incorrect salary or material deduction', 4, 'hours', 2, 'days', 0),
 ('P3', 'Medium', 'Attendance, incentives, reimbursements', 1, 'days', 5, 'days', 0),
 ('P4', 'Low', 'General clarification', 1, 'days', 5, 'days', 0);

INSERT INTO escalation_rules (trigger, priority, notify_role, level) VALUES
 ('ack_breach', NULL, 'owner', 1), ('ack_breach', NULL, 'hr', 1),
 ('resolution_at_risk', NULL, 'owner', 1),
 ('resolution_breach', NULL, 'hr', 2), ('resolution_breach', 'P1', 'admin', 2),
 ('resolution_breach_1d', NULL, 'admin', 3);

INSERT INTO settings (key, value, updated_at) VALUES
 ('allowedEmailDomains', '[]', 0),
 ('brandPrimary', '"#0F766E"', 0),
 ('logoUrl', '""', 0),
 ('businessHours', '{"start":"09:30","end":"18:30","workingDays":[1,2,3,4,5]}', 0),
 ('cycle', '{"startDay":27,"endDay":26}', 0),
 ('reopenWindowDays', '7', 0),
 ('autoCloseResolved', 'true', 0),
 ('bookingChangeCutoffHours', '2', 0),
 ('maxTicketsPerHour', '10', 0),
 ('attachmentsEnabled', 'false', 0),
 ('emailNotifications', 'false', 0),
 ('slackNotifications', 'false', 0),
 ('retentionMonths', '84', 0),
 ('cadence', '{"triageDays":1,"validationDays":2,"sessionDays":3,"closureDays":5,"reportingDays":7}', 0);

INSERT INTO kb_articles (slug, title, body, category_id, status, sort_order, updated_at) VALUES
 ('how-to-raise-a-payroll-ticket', 'How to raise a payroll ticket',
  '**Draft - awaiting People & Culture approval.**' || char(10) || char(10) ||
  '1. Choose **Raise a Payroll Ticket** on the home page.' || char(10) ||
  '2. Check your details, then pick the payroll month and the type of query.' || char(10) ||
  '3. Describe what you expected and what you received. Amounts are optional.' || char(10) ||
  '4. Choose how you would like the query resolved, review and submit.' || char(10) || char(10) ||
  'You get a ticket ID such as `PP-202611-BLR-0001`. Keep it for reference and follow progress under **Track My Tickets**.', NULL, 'draft', 10, 0),
 ('how-the-payroll-panchayat-works', 'How The Payroll Panchayat works',
  '**Draft - awaiting People & Culture approval.**' || char(10) || char(10) ||
  'Every month, after salaries are credited, People & Culture opens a Payroll Panchayat: a short window to raise payroll questions, followed by review with Finance and, where useful, a one-on-one discussion slot.' || char(10) || char(10) ||
  'Urgent issues such as salary not credited can be raised at any time - you do not need to wait for the monthly session.', NULL, 'draft', 20, 0),
 ('understanding-your-payslip', 'Understanding your payslip', '**Draft - content to be written and approved by People & Culture.**', 1, 'draft', 30, 0),
 ('payroll-cycle-and-cut-off-dates', 'Payroll cycle and cut-off dates', '**Draft - content to be written and approved by People & Culture.**' || char(10) || char(10) || 'The payroll cycle configured in this portal runs from the 27th of the previous month to the 26th of the current month.', NULL, 'draft', 40, 0),
 ('salary-credit-timelines', 'Salary credit timelines', '**Draft - content to be written and approved by People & Culture.**', 1, 'draft', 50, 0),
 ('ctc-versus-take-home', 'CTC versus take-home salary', '**Draft - content to be written and approved by People & Culture.**', 1, 'draft', 60, 0),
 ('understanding-loss-of-pay', 'Understanding Loss of Pay', '**Draft - content to be written and approved by People & Culture.**', 2, 'draft', 70, 0),
 ('provident-fund-deductions', 'Provident Fund deductions', '**Draft - content to be written and approved by People & Culture.**', 3, 'draft', 80, 0),
 ('professional-tax', 'Professional Tax', '**Draft - content to be written and approved by People & Culture.**', 3, 'draft', 90, 0),
 ('income-tax-and-tds', 'Income tax and TDS', '**Draft - content to be written and approved by People & Culture.**', 4, 'draft', 100, 0),
 ('attendance-regularisation', 'Attendance regularisation', '**Draft - content to be written and approved by People & Culture.**', 2, 'draft', 110, 0),
 ('incentive-payment-timelines', 'Incentive payment timelines', '**Draft - content to be written and approved by People & Culture.**', 5, 'draft', 120, 0),
 ('reimbursement-process', 'Reimbursement process', '**Draft - content to be written and approved by People & Culture.**', 6, 'draft', 130, 0),
 ('full-and-final-settlement', 'Full and Final Settlement', '**Draft - content to be written and approved by People & Culture.**', 8, 'draft', 140, 0);
