# RW Kas backend

The backend mirrors the Finance sheet's `INVOICE` and `INVOICE DETAIL` tabs and computes running petty-cash reports. It does not change the source sheet. Configure the existing Google service-account file and `FINANCE_SHEET_ID` on the server using `GOOGLE_SERVICE_ACCOUNT_FILE`. The account needs read access to the sheet. No credentials belong in the repository.

The scheduler runs 30 seconds after startup and every 10 minutes by default. Set `FINANCE_SYNC_INTERVAL_MIN` to change the interval. The process must remain running. A failed or empty read leaves the previous mirror intact. Monitor `/api/rw-kas/sync-status` for the last successful pull and unknown payment-source lines.

Authenticated Finance, Owner and Admin users can use these routes.

- `GET /api/rw-kas` lists reports.
- `GET /api/rw-kas/running` returns the latest report summary.
- `GET /api/rw-kas/:id` returns report details.
- `POST /api/rw-kas/sync` refreshes the mirror.
- `POST /api/rw-kas` creates a topup report using `start_date` and `topup`.
- `PUT /api/rw-kas/:id` updates an unlocked report's settings.

Cash lines use the `1.110` prefix in `Kas & Bank`; bank lines use `1.12`. Unknown sources are not automatically counted as cash. Explicitly verified invoices can be listed in `include_refs` for a report. A bank-paid invoice cannot be forced into cash. Source payment status must be supplied for new invoices to be classified automatically. Historical RasaWorks reports and frontend screens are not imported by this module.

Run `node --test rwKas.test.js` from the backend directory after installing dependencies.
