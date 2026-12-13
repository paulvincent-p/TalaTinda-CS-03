import * as reports from '../services/report.service.js';
import { writeCsv } from '../utils/csvExport.js';
import { createXlsx } from '../utils/xlsxExport.js';
import { HttpError } from '../utils/errors.js';

const db = (req) => req.app.locals.db;

export const dashboard = (req, res) => res.json(reports.dashboard(db(req), req.user.storeId, req.user.role));
export const daily = (req, res) => res.json(reports.dailyReport(db(req), req.user.storeId, req.query.date || undefined));
export const monthly = (req, res) => res.json(reports.monthlyReport(db(req), req.user.storeId, req.query.month || undefined));
export const inventory = (req, res) => res.json(reports.inventoryValuation(db(req), req.user.storeId));
export const credit = (req, res) => res.json(reports.outstandingCredit(db(req), req.user.storeId));

export async function exportReport(req, res, next) {
  const format = req.query.format || 'xlsx';
  if (!['csv', 'xlsx'].includes(format)) throw new HttpError(400, 'Export format must be csv or xlsx');
  const report = reports.exportData(db(req), req.user.storeId, req.query.type, { from: req.query.from, to: req.query.to });
  if (format === 'csv') {
    const file = await writeCsv(`store${req.user.storeId}_${report.name}`, report.csv);
    res.download(file, `${report.name}.csv`, (err) => err && next(err));
    return;
  }
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .attachment(`${report.name}.xlsx`)
    .send(createXlsx(report));
}
