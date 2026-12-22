import { describe, expect, it, vi } from "vitest";
import { FixedAssetsService } from "./fixed-assets.service.js";

describe("FixedAssetsService.deleteAsset (hapus permanen pasca disposal/write-off)", () => {
  it("mengizinkan hapus permanen aset WRITTEN_OFF dan membalik semua jurnal POSTED bila reverseJournals=true", async () => {
    const reverse = vi.fn().mockResolvedValue({});
    const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
    const deleteAssetRow = vi.fn().mockResolvedValue({ id: 7, assetCode: "AST-2026-00001" });

    const tx = {
      journalEntry: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([{ id: 101 }]) // FIXED_ASSET_ACQUISITION
          .mockResolvedValueOnce([{ id: 102 }, { id: 101 }]), // postedJournals
      },
      faAssetDisposal: {
        findMany: vi.fn().mockResolvedValue([{ journalEntryId: 102 }]),
        deleteMany,
      },
      faDepreciationSchedule: { findMany: vi.fn().mockResolvedValue([]), deleteMany },
      faAmortizationSchedule: { deleteMany },
      faDepreciationBook: { deleteMany },
      faAssetAssignment: { deleteMany },
      faAssetTransfer: { deleteMany },
      faAssetDocument: { deleteMany },
      faAssetRevaluation: { deleteMany },
      faAssetAuditItem: { deleteMany },
      faAssetMaintenanceRef: { deleteMany },
      faAssetLedger: { findMany: vi.fn().mockResolvedValue([]), deleteMany },
      maintPlanAsset: { deleteMany },
      faAsset: { delete: deleteAssetRow },
    };

    const prisma = {
      main: {
        $transaction: vi.fn(async (cb: (client: any) => Promise<any>) => cb(tx)),
      },
    };

    const service = new FixedAssetsService(prisma as any, { reverse } as any);
    vi.spyOn(service, "getAsset").mockResolvedValue({
      id: 7,
      assetCode: "AST-2026-00001",
      status: "WRITTEN_OFF",
      accumulatedDepreciation: 250000,
    } as any);

    const res = await service.deleteAsset(7, { id: 1 }, { reverseJournals: true });

    expect(prisma.main.$transaction).toHaveBeenCalledTimes(1);
    expect(reverse).toHaveBeenCalledTimes(2);
    expect(reverse).toHaveBeenNthCalledWith(
      1,
      102,
      expect.stringContaining("AST-2026-00001"),
      undefined,
      undefined,
      1,
      tx,
    );
    expect(deleteAssetRow).toHaveBeenCalledWith({ where: { id: 7 } });
    expect(res.assetCode).toBe("AST-2026-00001");
  });
});
