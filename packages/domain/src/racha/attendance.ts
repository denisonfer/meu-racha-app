type TConfirmedPerson = {
  id: string;
  name: string;
  didAttend: boolean;
  arrivedAt: string | null;
};

const compareNames = new Intl.Collator("pt-BR").compare;

function arrivalKey(person: TConfirmedPerson) {
  if (!person.didAttend) return { group: 2, millis: 0, micros: 0 };
  // o banco sempre grava a hora: nulo é toque ainda sem resposta, o mais recente
  if (person.arrivedAt === null) return { group: 1, millis: 0, micros: 0 };

  // Date resolve o offset. A fração fica separada para manter os microssegundos do banco.
  const fraction = person.arrivedAt.match(/\.\d{1,6}(?=[+-]|Z$)/)?.[0] ?? "";
  return {
    group: 0,
    millis: Date.parse(person.arrivedAt.replace(fraction, "")),
    micros: Number(fraction.slice(1).padEnd(6, "0")),
  };
}

export function sortConfirmedByArrival<T extends TConfirmedPerson>(
  people: readonly T[]
): T[] {
  return people
    .map((person) => ({ person, ...arrivalKey(person) }))
    .sort((a, b) => {
      if (a.group !== b.group) return a.group - b.group;
      if (a.group === 2) return compareNames(a.person.name, b.person.name);
      const byTime = a.millis - b.millis || a.micros - b.micros;
      if (byTime) return byTime;
      if (a.person.id < b.person.id) return -1;
      if (a.person.id > b.person.id) return 1;
      return 0;
    })
    .map(({ person }) => person);
}
