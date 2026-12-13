import { describe, expect, it } from "vitest";

import { AccountSubtype, AccountType } from "../enum";
import {
  pickOwnerContributionAccount,
  pickOwnerDrawingAccount,
} from "./owner-equity";

describe("owner equity account selection", () => {
  it("picks German SKR04 1800 Privatentnahmen and 1890 Privateinlagen separately", () => {
    const accounts = [
      {
        id: "cap",
        code: "0800",
        name: "Stammkapital",
        type: AccountType.EQUITY,
        subtype: AccountSubtype.SHARE_CAPITAL,
      },
      {
        id: "ret",
        code: "0860",
        name: "Gewinnvortrag",
        type: AccountType.EQUITY,
        subtype: AccountSubtype.RETAINED_EARNINGS,
      },
      {
        id: "draw",
        code: "1800",
        name: "Privatentnahmen",
        type: AccountType.EQUITY,
        subtype: AccountSubtype.OTHER,
      },
      {
        id: "contrib",
        code: "1890",
        name: "Privateinlagen",
        type: AccountType.EQUITY,
        subtype: AccountSubtype.OTHER,
      },
    ];

    expect(pickOwnerDrawingAccount(accounts)?.id).toBe("draw");
    expect(pickOwnerContributionAccount(accounts)?.id).toBe("contrib");
  });

  it("falls back to the single plain owner equity account when contributions and drawings share one account", () => {
    const accounts = [
      {
        id: "owner",
        code: "3100",
        name: "Owner drawings",
        type: AccountType.EQUITY,
        subtype: AccountSubtype.OTHER,
      },
    ];

    expect(pickOwnerDrawingAccount(accounts)?.id).toBe("owner");
    expect(pickOwnerContributionAccount(accounts)?.id).toBe("owner");
  });

  it("returns undefined for corporations with only share capital and retained earnings", () => {
    const accounts = [
      {
        id: "cap",
        code: "0800",
        name: "Stammkapital",
        type: AccountType.EQUITY,
        subtype: AccountSubtype.SHARE_CAPITAL,
      },
      {
        id: "ret",
        code: "0860",
        name: "Gewinnvortrag",
        type: AccountType.EQUITY,
        subtype: AccountSubtype.RETAINED_EARNINGS,
      },
    ];

    expect(pickOwnerDrawingAccount(accounts)).toBeUndefined();
    expect(pickOwnerContributionAccount(accounts)).toBeUndefined();
  });
});
