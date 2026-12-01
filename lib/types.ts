import type { CreditCardSummary } from "@/lib/domain/account-net-worth";
export type TransactionType = "INCOME" | "EXPENSE";

export type RecurrenceFrequency = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";

export type RecurringTransaction = {
  id: string;
  title: string;
  amount: number;
  type: TransactionType;
  category: string;
  frequency: RecurrenceFrequency;
  startDate: string;
  endDate: string | null;
  lastProcessedAt: string | null;
  createdAt: string;
};

export type Transaction = {
  id: string;
  title: string;
  amount: number;
  currency: string;
  baseAmount: number;
  type: TransactionType;
  category: string;
  date: string;
  tags: string[];
  createdAt: string;
  financeAccountId: string | null;
  /** Shared by the parts of a split transaction; null for ordinary transactions. */
  splitGroupId: string | null;
};

export type TransactionFilters = {
  search?: string;
  category?: string;
  type?: TransactionType;
  dateFrom?: string;
  dateTo?: string;
  minAmount?: number;
  maxAmount?: number;
  tags?: string[];
};

export type TransactionListPagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type TransactionListResponse = {
  data: Transaction[];
  pagination: TransactionListPagination;
  meta: { categories: string[]; tags: string[]; totalUnfiltered: number };
};

export type MonthlyReportCategoryRow = {
  category: string;
  amount: number;
  percentOfTotal: number;
  transactionCount: number;
};

export type MonthlyReportComparison = {
  previousMonth: string;
  previousMonthLabel: string;
  incomeChangePercent: number | null;
  expenseChangePercent: number | null;
  savingsChangePercent: number | null;
};

export type MonthlyReportDailyPoint = {
  date: string;
  amount: number;
};

export type MonthlyReport = {
  month: string;
  monthLabel: string;
  monthLabelLong: string;
  generatedAt: string;
  summary: {
    totalIncome: number;
    totalExpenses: number;
    savings: number;
    savingsRate: number | null;
    transactionCount: number;
  };
  comparison: MonthlyReportComparison;
  topExpenseCategories: MonthlyReportCategoryRow[];
  topIncomeCategories: MonthlyReportCategoryRow[];
  charts: {
    incomeVsExpenses: { month: string; income: number; expenses: number };
    expenseByCategory: Array<{ category: string; amount: number }>;
    dailyExpenses: MonthlyReportDailyPoint[];
  };
};

export type MonthlyReportResponse = {
  report: MonthlyReport;
  availableMonths: string[];
};

export type Summary = {
  totalIncome: number;
  totalExpenses: number;
  netBalance: number;
};

export type BalanceChartPoint = {
  date: string;
  balance: number;
  /** That day's totals (absent in responses cached before they were added). */
  income?: number;
  expenses?: number;
};

export type MonthlyChartPoint = {
  month: string;
  income: number;
  expenses: number;
};

export type Budget = {
  id: string;
  category: string;
  monthlyLimit: number;
  month: number;
  year: number;
  rolloverEnabled: boolean;
  createdAt: string;
};

export type BudgetWithProgress = Budget & {
  spent: number;
  remaining: number;
  percentUsed: number;
  isOverBudget: boolean;
  isAtRisk: boolean;
  /** Unused (+) or overspent (-) amount carried in from last month; 0 unless rolloverEnabled. */
  rolloverAmount: number;
  /** monthlyLimit + rolloverAmount — the limit actually used for spent/remaining/percentUsed. */
  effectiveLimit: number;
};

/** One month that has at least one budget configured — an entry in the budget history. */
export type BudgetHistoryMonth = {
  month: number;
  year: number;
  budgetCount: number;
  totalLimit: number;
  categories: string[];
};

export type CopyBudgetsResult = {
  created: number;
  skipped: number;
};

export type FinanceAccountType =
  | "CHECKING"
  | "SAVINGS"
  | "CASH"
  | "CREDIT"
  | "INVESTMENT"
  | "CRYPTO"
  | "OTHER";

export type FinanceAccountSummary = {
  id: string;
  name: string;
  type: FinanceAccountType;
  openingBalance: number;
  currentBalance: number;
  /** Credit cards only. */
  creditLimit: number | null;
  isPrimary: boolean;
  transactionCount: number;
  /** Investment accounts valued from live-priced holdings. */
  holdingCount: number;
  createdAt: string;
};

export type Holding = {
  id: string;
  accountId: string;
  kind: "STOCK" | "CRYPTO" | "CASH";
  symbol: string;
  name: string | null;
  quantity: number;
  costBasis: number | null;
  /** Last quote in priceCurrency. */
  lastPrice: number | null;
  priceCurrency: string | null;
  /** Last market value in the user's currency. */
  lastValue: number | null;
  dayChangePercent: number | null;
  pricedAt: string | null;
};

/** Dashboard investments widget (GET /api/holdings/performance). */
export type PerformanceRow = {
  key: string;
  kind: "STOCK" | "CRYPTO";
  symbol: string;
  name: string | null;
  quantity: number;
  /** Current market value in the user's currency. */
  value: number;
  /** Latest price in the quote currency. */
  price: number | null;
  priceCurrency: string | null;
  /** % change over the period; null when history couldn't be fetched. */
  changePercent: number | null;
  points: number[];
};

export type PerformanceResponse = {
  period: string;
  currency: string;
  rows: PerformanceRow[];
  total: { value: number; change: number; changePercent: number | null };
  /** Symbols whose history was unavailable (shown without a % change). */
  unavailable: string[];
};

export type Transfer = {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  date: string;
  note: string | null;
};

export type BudgetHealth = {
  month: number;
  year: number;
  totalBudgets: number;
  onTrack: number;
  atRisk: number;
  overBudget: number;
  totalLimit: number;
  totalSpent: number;
  overallPercentUsed: number;
  budgets: BudgetWithProgress[];
};

export type TrendDirection = "up" | "down" | "flat";

export type DashboardInsightTone = "positive" | "negative" | "neutral" | "warning";

export type DashboardInsights = {
  headline: string;
  subline: string;
  tone: DashboardInsightTone;
  totalIncome: number;
  totalExpenses: number;
  netBalance: number;
  topCategory: CategorySpendingInsight | null;
  savingsTrendDirection: TrendDirection;
  savingsTrendChangePercent: number | null;
  incomeExpenseRatio: number | null;
  latestMonthLabel: string | null;
  latestMonthSavings: number | null;
};

export type CategorySpendingInsight = {
  category: string;
  amount: number;
  percentOfTotal: number;
};

export type MonthlySavingsPoint = {
  month: string;
  income: number;
  expenses: number;
  savings: number;
};

export type SpendingSpike = {
  month: string;
  expenses: number;
  previousExpenses: number;
  changePercent: number;
};

export type ImportRowStatus = "valid" | "invalid" | "duplicate";

export type ImportPreviewRowResponse = {
  rowNumber: number;
  status: ImportRowStatus;
  errors: string[];
  data: {
    title: string;
    amount: number;
    type: TransactionType;
    category: string;
    date: string;
    importHash: string;
    tags: string[];
    categorySource: "csv" | "rule" | "suggested";
  } | null;
};

export type ImportPreviewResponse = {
  rows: ImportPreviewRowResponse[];
  summary: {
    total: number;
    valid: number;
    invalid: number;
    duplicate: number;
  };
};

export type FinancialInsights = {
  highestSpendingCategory: CategorySpendingInsight | null;
  monthlySavingsTrend: MonthlySavingsPoint[];
  savingsTrendDirection: TrendDirection;
  savingsTrendChangePercent: number | null;
  averageDailySpending: number;
  expenseDaysCount: number;
  incomeExpenseRatio: number | null;
  totalIncome: number;
  totalExpenses: number;
  mostExpensiveMonth: { month: string; expenses: number } | null;
  spendingSpikes: SpendingSpike[];
  categoryBreakdown: Array<{ category: string; amount: number }>;
};

export type Asset = {
  id: string;
  name: string;
  category: string;
  value: number;
  asOfDate: string;
  notes: string | null;
  /** Gold holdings only (see lib/domain/gold.ts). */
  goldGrams: number | null;
  goldPurity: number | null;
  costBasis: number | null;
  createdAt: string;
  updatedAt: string;
};

export type Liability = {
  id: string;
  name: string;
  category: string;
  value: number;
  asOfDate: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type NetWorthHistoryPoint = {
  month: string;
  netWorth: number;
  totalAssets: number;
  totalLiabilities: number;
  savings: number;
  savingsRate: number | null;
};

export type NetWorthSummary = {
  totalAssets: number;
  totalLiabilities: number;
  netWorth: number;
  savingsRate: number | null;
  monthlyIncome: number;
  monthlyExpenses: number;
  monthlySavings: number;
  netWorthChangePercent: number | null;
  /** Portion of totalAssets / totalLiabilities that comes from the Accounts page. */
  accountAssets: number;
  accountLiabilities: number;
};

/** A finance account as it counts toward net worth (read-only on the Net Worth page). */
export type NetWorthAccountItem = {
  id: string;
  name: string;
  type: FinanceAccountType;
  balance: number;
  asset: number;
  liability: number;
};

export type NetWorthDashboardData = {
  current: NetWorthSummary;
  assets: Asset[];
  liabilities: Liability[];
  accounts: NetWorthAccountItem[];
  history: NetWorthHistoryPoint[];
};

export type Goal = {
  id: string;
  name: string;
  category: string | null;
  targetAmount: number;
  currentAmount: number;
  targetDate: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DashboardDatePreset =
  | "this_week"
  | "this_month"
  | "last_month"
  | "last_3_months"
  | "custom";

export type DashboardDateRange = {
  preset: DashboardDatePreset;
  dateFrom: string;
  dateTo: string;
};

export type KpiTrendComparison = {
  direction: TrendDirection;
  changePercent: number | null;
  label: string;
  positiveIsGood: boolean;
};

export type DashboardKpis = {
  savingsRate: number | null;
  savingsRateTrend: KpiTrendComparison;
  projectedMonthlySpending: number;
  projectedMonthlySpendingTrend: KpiTrendComparison;
  averageDailySpending: number;
  averageDailySpendingTrend: KpiTrendComparison;
  largestExpenseCategory: CategorySpendingInsight | null;
  largestExpenseCategoryTrend: KpiTrendComparison;
  monthlyBurnRate: number;
  monthlyBurnRateTrend: KpiTrendComparison;
  expenseDaysCount: number;
  rangeDayCount: number;
};

export type DashboardMetrics = {
  summary: Summary;
  balanceChartData: BalanceChartPoint[];
  monthlyChartData: MonthlyChartPoint[];
  insights: DashboardInsights | null;
  kpis: DashboardKpis;
  dateRange: DashboardDateRange;
};

export type DashboardData = DashboardMetrics & {
  budgetHealth: BudgetHealth;
  budgetWarnings: BudgetWithProgress[];
  netWorth: NetWorthDashboardData;
  creditCards: CreditCardSummary;
};

export type { CreditCardSummary, CreditCardUtilization } from "@/lib/domain/account-net-worth";

export type {
  DashboardLayoutPreferences,
  DashboardWidgetConfig,
  DashboardWidgetId,
} from "@/lib/domain/dashboard-layout";
