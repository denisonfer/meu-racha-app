import { describe, expect, test } from "bun:test";
import { parseSortProposal } from "@meu-racha/domain";
import {
  PROPOSAL_READY,
  PROPOSAL_STALE,
} from "../../../../../../packages/domain/src/sorteio/parse.fixtures";
import { rerunNotice, type TRerunAction } from "./rerun-notice";

const proposal = (over: Record<string, unknown> = {}, base = PROPOSAL_READY) =>
  parseSortProposal({ ...base, ...over }, () => null);

const inTeams = "1ccd024a-0826-4643-a985-42d6cb7cfdb5";
const APPLY: TRerunAction = { kind: "apply" };
const CLEAR: TRerunAction = { kind: "clear", personId: inTeams };
const SORT: TRerunAction = { kind: "sort" };

const COMPLETE = "As trocas entre os Times completos serão desfeitas.";
const LEFTOVER = "Quem você passou para o Time incompleto continua nele.";
const SORT_LEFTOVER =
  "Sortear de novo desfaz as trocas que você fez, inclusive com o Time incompleto.";

describe("aplicar e desfazer", () => {
  test("45: só avisa com troca entre Times completos", () => {
    for (const action of [APPLY, CLEAR]) {
      expect(rerunNotice(action, proposal())).toBeNull();
      expect(
        rerunNotice(action, proposal({ swap_count: 1, leftover_edited: true }))
      ).toBeNull();
      expect(rerunNotice(action, proposal({ has_complete_swap: true }))).toBe(
        COMPLETE
      );
      expect(
        rerunNotice(
          action,
          proposal({ has_complete_swap: true, leftover_edited: true })
        )
      ).toBe(`${COMPLETE} ${LEFTOVER}`);
    }
  });

  test("39: nos Times menores não fala em completos", () => {
    expect(
      rerunNotice(APPLY, proposal({ mode: "split", has_complete_swap: true }))
    ).toBe("As trocas entre os Times serão desfeitas.");
  });

  test("26: Desfazer de quem está fora dos Times só apaga, sem aviso", () => {
    expect(
      rerunNotice(
        { kind: "clear", personId: "fora" },
        proposal({ has_complete_swap: true })
      )
    ).toBeNull();
  });

  test("T6c: com o rascunho desatualizado não há aviso", () => {
    const stale = proposal(
      { has_complete_swap: true },
      PROPOSAL_STALE as never
    );
    expect(rerunNotice(CLEAR, stale)).toBeNull();
    expect(rerunNotice(APPLY, stale)).toBeNull();
  });
});

describe("sortear de novo", () => {
  test("diz quantas trocas se perdem", () => {
    expect(rerunNotice(SORT, proposal())).toBeNull();
    expect(rerunNotice(SORT, proposal({ swap_count: 1 }))).toBe(
      "Sortear de novo desfaz a troca que você fez."
    );
    expect(rerunNotice(SORT, proposal({ swap_count: 2 }))).toBe(
      "Sortear de novo desfaz as 2 trocas que você fez."
    );
  });

  test("34: com o incompleto alterado avisa, mesmo com 0 trocas", () => {
    expect(
      rerunNotice(SORT, proposal({ swap_count: 0, leftover_edited: true }))
    ).toBe(SORT_LEFTOVER);
    expect(
      rerunNotice(SORT, proposal({ swap_count: 2, leftover_edited: true }))
    ).toBe(SORT_LEFTOVER);
  });

  test("vale também com o rascunho desatualizado", () => {
    expect(
      rerunNotice(SORT, proposal({ swap_count: 1 }, PROPOSAL_STALE as never))
    ).not.toBeNull();
  });
});
