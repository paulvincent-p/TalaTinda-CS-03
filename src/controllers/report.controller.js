import * as reports from '../services/report.service.js';
import { writeCsv } from '../utils/csvExport.js';

const db = (req) => req.app.locals.db;
export const dashboard = (req, res) => res.json(reports.dashboard(db(req), req.user.storeId, req.user.role));
export const daily = (req, res) => res.json(reports.dailyReport(db(req), req.user.storeId, req.query.date || undefined));
export const monthly = (req, res) => res.json(reports.monthlyReport(db(req), req.user.storeId, req.query.month || undefined));
export const inventory = (req, res) => res.json(reports.inventoryValuation(db(req), req.user.storeId));
export const credit = (req, res) => res.json(reports.outstandingCredit(db(req), req.user.storeId));

export async function exportCsv(req, res, next) {
  const { name, csv } = reports.exportData(db(req), req.user.storeId, req.query.type, { from: req.query.from, to: req.query.to });
  const file = await writeCsv(`store${req.user.storeId}_${name}`, csv);
  res.download(file, `${name}.csv`, (err) => err && next(err));
}
