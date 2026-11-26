/**
 * What Directive (EU) 2023/970 requires from an employer of a given size.
 * Dates are the directive's own; each member state's transposition can be stricter or earlier,
 * so the tool always tells the user to confirm against national law.
 */

export interface Obligation {
  id: string;
  title: string;
  applies: boolean;
  when: string;
  detail: string;
  article: string;
}

export interface ReportingSchedule {
  applies: boolean;
  firstReport: string | null;
  frequency: string | null;
  firstReferenceYear: number | null;
}

export function reportingSchedule(headcount: number): ReportingSchedule {
  if (headcount >= 250) return { applies: true, firstReport: '7 June 2027', frequency: 'every year', firstReferenceYear: 2026 };
  if (headcount >= 150) return { applies: true, firstReport: '7 June 2027', frequency: 'every 3 years', firstReferenceYear: 2026 };
  if (headcount >= 100) return { applies: true, firstReport: '7 June 2031', frequency: 'every 3 years', firstReferenceYear: 2030 };
  return { applies: false, firstReport: null, frequency: null, firstReferenceYear: null };
}

export function obligations(headcount: number): Obligation[] {
  const schedule = reportingSchedule(headcount);
  const list: Obligation[] = [
    {
      id: 'pay-ranges',
      title: 'Pay range in job ads (or before the interview)',
      applies: true,
      when: 'Now — national laws applied from 7 June 2026',
      detail: 'Candidates get the initial pay or its range, based on objective gender-neutral criteria. Job titles and ads must be gender-neutral.',
      article: 'Art. 5(1)',
    },
    {
      id: 'pay-history',
      title: 'No questions about pay history',
      applies: true,
      when: 'Now',
      detail: 'Employers may not ask applicants about their current or previous pay.',
      article: 'Art. 5(2)',
    },
    {
      id: 'pay-criteria',
      title: 'Gender-neutral pay and progression criteria',
      applies: true,
      when: 'Now',
      detail: 'Employees can see the criteria used to set pay, pay levels and career progression. They must be objective and gender-neutral.',
      article: 'Art. 6',
    },
    {
      id: 'right-to-info',
      title: 'Employees can ask for their pay level vs. peers',
      applies: true,
      when: 'Now — answer within 2 months',
      detail: 'Individual pay level and average pay of women and men doing the same work or work of equal value. Member states may exempt employers under 50 staff from parts of this.',
      article: 'Art. 7',
    },
    {
      id: 'reporting',
      title: 'Gender pay gap report',
      applies: schedule.applies,
      when: schedule.applies ? `First report ${schedule.firstReport} (data for ${schedule.firstReferenceYear}), then ${schedule.frequency}` : 'Not required below 100 employees',
      detail: 'Mean and median gap overall and by category of workers, variable pay, pay quartiles, share receiving bonuses. Employees and their representatives must be able to see it.',
      article: 'Art. 9',
    },
    {
      id: 'joint-assessment',
      title: 'Joint pay assessment',
      applies: schedule.applies,
      when: 'Within 6 months of a report that shows a gap of 5% or more in any category that cannot be justified',
      detail: 'Employer and employee representatives analyse the gap and fix it. Fines and compensation claims follow if ignored.',
      article: 'Art. 10',
    },
    {
      id: 'burden-of-proof',
      title: 'Burden of proof sits with the employer',
      applies: true,
      when: 'Now',
      detail: 'In a pay discrimination claim the employer must prove there was no discrimination. Missing documentation of pay criteria becomes a liability.',
      article: 'Art. 18',
    },
  ];
  return list;
}
