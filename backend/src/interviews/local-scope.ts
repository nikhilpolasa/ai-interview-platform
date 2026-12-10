import { Prisma } from '@prisma/client';

export type LocalInterviewScope = { ownerId: string; interviewIds: string[]; admitAfter?: Date } |
  { disposableAdmitAfter: Date };

export function inLocalScope(scope: LocalInterviewScope, session: { id: string; userId: string; admittedAt?: Date }) {
  if ('disposableAdmitAfter' in scope) return !!session.admittedAt && session.admittedAt >= scope.disposableAdmitAfter;
  return session.userId === scope.ownerId &&
    (scope.interviewIds.includes(session.id) || (!!scope.admitAfter && !!session.admittedAt && session.admittedAt >= scope.admitAfter));
}

// The caller's Interview alias is i. Both branches require an explicitly authorized owner.
export function localScopeSql(scope?: LocalInterviewScope) {
  if (!scope) return Prisma.empty;
  const admittedSql = (after: Date) => Prisma.sql`EXISTS (
    SELECT 1 FROM "InterviewPreparation" b WHERE b."interviewId" = i.id AND b."ownerId" = i."userId"
    AND b."createdAt" >= CAST(${after.toISOString().slice(0, -1)} AS timestamp))`;
  if ('disposableAdmitAfter' in scope) return Prisma.sql`AND ${admittedSql(scope.disposableAdmitAfter)}`;
  const ids = scope.interviewIds.length ? Prisma.sql`i.id IN (${Prisma.join(scope.interviewIds)})` : Prisma.sql`FALSE`;
  const admitted = scope.admitAfter ? admittedSql(scope.admitAfter) : Prisma.sql`FALSE`;
  return Prisma.sql`AND i."userId" = ${scope.ownerId} AND (${ids} OR ${admitted})`;
}
