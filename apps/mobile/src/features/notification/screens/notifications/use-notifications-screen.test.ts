import { describe, expect, test } from "bun:test";
import { notificationHref } from "./notification-href";

const RACHA = "r1";
const EVENT = "e1";

const home = `/racha/${RACHA}`;
const attendance = `/racha/${RACHA}/event/${EVENT}/attendance`;
const requests = `/racha/${RACHA}/requests`;
const sort = `/racha/${RACHA}/event/${EVENT}/sort`;
const resenha = `/racha/${RACHA}/event/${EVENT}/resenha`;

describe("notificationHref", () => {
  test("alvo excluído, fora do racha ou evento cancelado não abre", () => {
    expect(
      notificationHref({
        kind: "join_approved",
        target: "racha_deleted",
        rachaId: RACHA,
        eventId: null,
      })
    ).toBeNull();
    expect(
      notificationHref({
        kind: "event_created",
        target: "not_member",
        rachaId: RACHA,
        eventId: null,
      })
    ).toBeNull();
    expect(
      notificationHref({
        kind: "sort_confirmed",
        target: "event_cancelled",
        rachaId: RACHA,
        eventId: EVENT,
      })
    ).toBeNull();
  });

  test("pedido recusado e expulsão não abrem", () => {
    expect(
      notificationHref({
        kind: "join_refused",
        target: "available",
        rachaId: RACHA,
        eventId: null,
      })
    ).toBeNull();
    expect(
      notificationHref({
        kind: "expelled",
        target: "available",
        rachaId: RACHA,
        eventId: null,
      })
    ).toBeNull();
  });

  test("pedido para entrar abre Pedidos", () => {
    expect(
      notificationHref({
        kind: "join_request",
        target: "available",
        rachaId: RACHA,
        eventId: null,
      })
    ).toBe(requests);
  });

  test("sorteio e troca de time abrem Times, ou a Resenha se o evento acabou", () => {
    expect(
      notificationHref({
        kind: "sort_confirmed",
        target: "available",
        rachaId: RACHA,
        eventId: EVENT,
      })
    ).toBe(sort);
    expect(
      notificationHref({
        kind: "team_changed",
        target: "available",
        rachaId: RACHA,
        eventId: EVENT,
      })
    ).toBe(sort);
    expect(
      notificationHref({
        kind: "sort_confirmed",
        target: "event_finished",
        rachaId: RACHA,
        eventId: EVENT,
      })
    ).toBe(resenha);
    expect(
      notificationHref({
        kind: "team_changed",
        target: "event_finished",
        rachaId: RACHA,
        eventId: EVENT,
      })
    ).toBe(resenha);
  });

  test("sem eventId, Times não abrem", () => {
    expect(
      notificationHref({
        kind: "sort_confirmed",
        target: "available",
        rachaId: RACHA,
        eventId: null,
      })
    ).toBeNull();
    expect(
      notificationHref({
        kind: "team_changed",
        target: "event_finished",
        rachaId: RACHA,
        eventId: null,
      })
    ).toBeNull();
  });

  test.each([
    "event_created",
    "waitlist_promoted",
    "attendance_changed",
  ] as const)("%s abre a home do Racha", (kind) => {
    expect(
      notificationHref({
        kind,
        target: "available",
        rachaId: RACHA,
        eventId: EVENT,
      })
    ).toBe(home);
  });

  test("presence_reminder abre a Presença do Evento", () => {
    expect(
      notificationHref({
        kind: "presence_reminder",
        target: "available",
        rachaId: RACHA,
        eventId: EVENT,
      })
    ).toBe(attendance);
  });

  test("presence_reminder sem Evento não abre", () => {
    expect(
      notificationHref({
        kind: "presence_reminder",
        target: "available",
        rachaId: RACHA,
        eventId: null,
      })
    ).toBeNull();
  });

  // Decisão de 11/10/2026: o que só informa não leva a lugar nenhum.
  test.each([
    "join_approved",
    "event_changed",
    "event_cancelled",
    "role_changed",
    "ownership_transferred",
    "conduction_taken",
    "credit_created",
  ] as const)("%s só informa, não abre", (kind) => {
    expect(
      notificationHref({
        kind,
        target: "available",
        rachaId: RACHA,
        eventId: EVENT,
      })
    ).toBeNull();
  });

  // spec 26: o Aviso da aba leva o Dono à conferência
  test("receipt_queued com receiptId abre a conferência", () => {
    expect(
      notificationHref({
        kind: "receipt_queued",
        target: "available",
        rachaId: RACHA,
        eventId: EVENT,
        receiptId: "c1",
      })
    ).toBe(`/racha/${RACHA}/receipt/c1`);
  });

  test("receipt_queued sem receiptId não abre", () => {
    expect(
      notificationHref({
        kind: "receipt_queued",
        target: "available",
        rachaId: RACHA,
        eventId: EVENT,
        receiptId: null,
      })
    ).toBeNull();
  });

  test("receipt_rejected abre a Presença do Evento", () => {
    expect(
      notificationHref({
        kind: "receipt_rejected",
        target: "available",
        rachaId: RACHA,
        eventId: EVENT,
        receiptId: "c1",
      })
    ).toBe(attendance);
  });
});
