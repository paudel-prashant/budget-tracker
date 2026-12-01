-- Purely additive: CRYPTO account type (crypto exchanges/wallets, kept apart from stock accounts).
-- Apply with `npm run db:migrate:deploy`, never `prisma migrate dev` (see 20260805120000 re: drift).

-- AlterEnum
ALTER TYPE "FinanceAccountType" ADD VALUE 'CRYPTO';
