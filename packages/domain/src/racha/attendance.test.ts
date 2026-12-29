import { expect, test } from "bun:test";
import { sortConfirmedByArrival } from "./attendance";

test("mistura linha e goleiro pela chegada, com veio sem hora depois e ausentes por nome", () => {
  const people = [
    {
      id: "1",
      name: "Zeca",
      didAttend: false,
      arrivedAt: null,
      isGoalkeeper: false,
    },
    {
      id: "2",
      name: "Bia",
      didAttend: true,
      arrivedAt: "2026-12-18T20:30:00-03:00",
      isGoalkeeper: false,
    },
    {
      id: "3",
      name: "Carlos",
      didAttend: true,
      arrivedAt: null,
      isGoalkeeper: false,
    },
    {
      id: "4",
      name: "Álvaro",
      didAttend: false,
      arrivedAt: null,
      isGoalkeeper: false,
    },
    {
      id: "5",
      name: "Davi",
      didAttend: true,
      arrivedAt: "2026-12-18T22:30:00+00:00",
      isGoalkeeper: true,
    },
  ];

  expect(sortConfirmedByArrival(people).map((person) => person.id)).toEqual([
    "5",
    "2",
    "3",
    "4",
    "1",
  ]);
  expect(people.map((person) => person.id)).toEqual(["1", "2", "3", "4", "5"]);
});

test("distingue microssegundos no mesmo milissegundo e desempata a mesma hora por ID", () => {
  const people = [
    { id: "a", arrivedAt: "2026-12-18T22:04:00.123457+00:00" },
    { id: "c", arrivedAt: "2026-12-18T22:04:00.123456+00:00" },
    { id: "b", arrivedAt: "2026-12-18T19:04:00.123456-03:00" },
    { id: "d", arrivedAt: "2026-12-18T22:04:00+00:00" },
  ].map((person) => ({ ...person, didAttend: true, name: person.id }));

  expect(sortConfirmedByArrival(people).map((person) => person.id)).toEqual([
    "d",
    "b",
    "c",
    "a",
  ]);
});

test("veio sem hora empata por ID, antes de quem não chegou", () => {
  const people = [
    { id: "c", didAttend: false, arrivedAt: null },
    { id: "b", didAttend: true, arrivedAt: null },
    { id: "a", didAttend: true, arrivedAt: null },
  ].map((person) => ({ ...person, name: person.id }));

  expect(sortConfirmedByArrival(people).map((person) => person.id)).toEqual([
    "a",
    "b",
    "c",
  ]);
});
