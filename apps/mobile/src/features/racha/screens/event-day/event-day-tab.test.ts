import { expect, test } from "bun:test";
import { eventDayTab } from "./event-day-tab";

test("aba inicial: sem tab, Lista; Times só com tab=times e Times para mostrar", () => {
  expect(eventDayTab(undefined, "shown")).toEqual({
    tab: "lista",
    hasTabs: true,
    rewritesToList: false,
  });
  // 14: vale também para o encerrado, que abre em Times só por link direto
  expect(eventDayTab("times", "shown")).toEqual({
    tab: "times",
    hasTabs: true,
    rewritesToList: false,
  });
  expect(eventDayTab("outra", "shown").tab).toBe("lista");
});

test("10 e 12: tab=times sem Times é regravado como lista", () => {
  expect(eventDayTab("times", "none")).toEqual({
    tab: "lista",
    hasTabs: false,
    rewritesToList: true,
  });
  expect(eventDayTab(undefined, "none")).toEqual({
    tab: "lista",
    hasTabs: false,
    rewritesToList: false,
  });
});

test("carregando ou com erro, tab=times espera em Times", () => {
  expect(eventDayTab("times", "loading")).toEqual({
    tab: "times",
    hasTabs: false,
    rewritesToList: false,
  });
  expect(eventDayTab("times", "error")).toEqual({
    tab: "times",
    hasTabs: true,
    rewritesToList: false,
  });
  // 6: quem está na Lista não ganha seletor por causa de um erro em Times
  expect(eventDayTab("lista", "error").hasTabs).toBe(false);
});
