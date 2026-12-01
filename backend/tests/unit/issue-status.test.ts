import { describe, expect, it } from "vitest";
import { IssueStatus, UserRole } from "../../src/generated/prisma/enums.ts";
import { allowedTransitions, assertTransition } from "../../src/modules/issues/issue-status.ts";

describe("durum makinesi", () => {
  it("operatör NEW kaydı doğrulayabilir, reddedebilir veya atayabilir", () => {
    expect(allowedTransitions(IssueStatus.NEW, UserRole.OPERATOR).sort()).toEqual(
      [IssueStatus.ASSIGNED, IssueStatus.DUPLICATE, IssueStatus.REJECTED, IssueStatus.VERIFIED].sort(),
    );
  });

  it("NEW → RESOLVED geçişi yoktur", () => {
    expect(() => assertTransition(IssueStatus.NEW, IssueStatus.RESOLVED, UserRole.ADMIN)).toThrowError(/geçilemez/);
  });

  it("vatandaş iş atayamaz ama çözümü onaylayabilir / itiraz edebilir", () => {
    expect(() => assertTransition(IssueStatus.VERIFIED, IssueStatus.ASSIGNED, UserRole.CITIZEN)).toThrowError();
    expect(() => assertTransition(IssueStatus.RESOLVED, IssueStatus.REOPENED, UserRole.CITIZEN)).not.toThrow();
  });

  it("saha personeli işi başlatıp çözebilir", () => {
    expect(() => assertTransition(IssueStatus.ASSIGNED, IssueStatus.IN_PROGRESS, UserRole.FIELD_AGENT)).not.toThrow();
    expect(() => assertTransition(IssueStatus.IN_PROGRESS, IssueStatus.RESOLVED, UserRole.FIELD_AGENT)).not.toThrow();
  });
});
