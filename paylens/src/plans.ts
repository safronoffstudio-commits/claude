export type PlanId = 'free' | 'team' | 'business' | 'partner';
export type PaidPlanId = Exclude<PlanId, 'free'>;

export interface Plan {
  id: PlanId;
  name: string;
  /** Monthly price in EUR. */
  price: number;
  tagline: string;
  /** Workers in one uploaded file. */
  maxEmployees: number;
  /** Saved reports at any time. */
  maxReports: number;
  exports: boolean;
  shareLinks: boolean;
  infoLetters: boolean;
  /** Client labels and white-label share pages, for consultancies and payroll bureaus. */
  partner: boolean;
}

export const PLANS: Record<PlanId, Plan> = {
  free: { id: 'free', name: 'Free', price: 0, tagline: 'See your gap in five minutes', maxEmployees: 100, maxReports: 1, exports: false, shareLinks: false, infoLetters: false, partner: false },
  team: { id: 'team', name: 'Team', price: 149, tagline: 'Employers up to 300 people', maxEmployees: 300, maxReports: 12, exports: true, shareLinks: true, infoLetters: false, partner: false },
  business: { id: 'business', name: 'Business', price: 399, tagline: 'Up to 1,500 people, with employee letters', maxEmployees: 1500, maxReports: 200, exports: true, shareLinks: true, infoLetters: true, partner: false },
  partner: { id: 'partner', name: 'Partner', price: 1199, tagline: 'For consultancies and payroll bureaus — every client, white-label', maxEmployees: 10_000, maxReports: 5_000, exports: true, shareLinks: true, infoLetters: true, partner: true },
};

export const PAID_PLANS: PaidPlanId[] = ['team', 'business', 'partner'];
export const isPaidPlan = (id: string): id is PaidPlanId => (PAID_PLANS as string[]).includes(id);
export const getPlan = (id: string): Plan => PLANS[id as PlanId] ?? PLANS.free;
