import type { Analysis, CategoryRow } from './analysis.js';
import { gap } from './analysis.js';

/**
 * Article 7 answer: an employee may ask for their individual pay level and the average pay levels,
 * broken down by sex, of workers doing the same work or work of equal value.
 * Only aggregates are used — small cohorts are suppressed so no one's pay can be read off the answer.
 */

export interface InfoRequestInput {
  organisation: string;
  employeeName: string;
  category: string;
  /** Employee's own annual gross pay, FTE-equivalent — supplied by HR, never stored. */
  individualPay?: number;
  currency: string;
  date: string;
}

export interface InfoResponse {
  suppressed: boolean;
  reason?: string;
  category?: CategoryRow;
  text: string;
}

const money = (n: number | null, currency: string): string =>
  n === null ? 'n/a' : `${currency} ${Math.round(n).toLocaleString('en-US')}`;

export function buildInfoResponse(analysis: Analysis, input: InfoRequestInput): InfoResponse {
  const category = analysis.categories.find((c) => c.name.toLowerCase() === input.category.toLowerCase());
  if (!category) return { suppressed: true, reason: 'Category not found in this report.', text: '' };

  const min = analysis.options.minCohort;
  if (category.total.f < min || category.total.m < min) {
    return {
      suppressed: true,
      category,
      reason: `Fewer than ${min} women or men in "${category.name}" — publishing averages could reveal individual pay. Merge this category with a comparable one (work of equal value) and re-run the analysis, or answer without the split.`,
      text: '',
    };
  }

  const g = gap(category.total.mMean, category.total.fMean);
  const lines = [
    `${input.date}`,
    '',
    `Dear ${input.employeeName},`,
    '',
    `Thank you for your request under Article 7 of Directive (EU) 2023/970 on pay transparency. You asked for information on your pay level and the average pay levels of workers who do the same work as you or work of equal value.`,
    '',
    `Category of workers: ${category.name}`,
    '',
  ];
  if (input.individualPay !== undefined) lines.push(`Your individual pay level (annual gross, full-time equivalent): ${money(input.individualPay, input.currency)}`, '');
  lines.push(
    'Average pay levels in your category, annual gross, full-time equivalent:',
    `  • Women (${category.total.f} workers): ${money(category.total.fMean, input.currency)}`,
    `  • Men (${category.total.m} workers): ${money(category.total.mMean, input.currency)}`,
    `  • Difference (men − women, as a share of men): ${g === null ? 'n/a' : `${g}%`}`,
    '',
    'These averages include base pay and variable components. They are calculated on the same basis as our gender pay gap report.',
    '',
    'You can ask us to clarify or correct any of this information, and you may also request it through your employee representatives or the equality body in this country. We will answer within two months of receiving your request.',
    '',
    'Please keep this information confidential and use it only to assess whether your right to equal pay has been respected.',
    '',
    'Kind regards,',
    input.organisation,
  );
  return { suppressed: false, category, text: lines.join('\n') };
}
