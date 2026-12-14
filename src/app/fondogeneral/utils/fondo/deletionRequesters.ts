import type { EmpresaEmpleado, User } from "@/types/firestore";

export type DeletionRequesterOption = {
  id: string;
  name: string;
  label: string;
  source: "user" | "control-horario";
  employeeIndex?: number;
};

type RequesterScope = {
  company: string;
  ownerId: string;
};

const normalize = (value: unknown): string =>
  String(value || "")
    .trim()
    .toLocaleLowerCase("es");

export const buildDeletionRequesterOptions = (
  users: readonly Partial<User>[],
  employees: readonly Partial<EmpresaEmpleado>[],
  scope: RequesterScope,
): DeletionRequesterOption[] => {
  const company = normalize(scope.company);
  const ownerId = String(scope.ownerId || "").trim();
  const byName = new Map<string, DeletionRequesterOption>();

  users.forEach((user) => {
    const id = String(user.id || "").trim();
    if (!id || user.isActive === false) return;

    const userOwnerId = String(user.ownerId || "").trim();
    const userCompany = normalize(user.ownercompanie);
    const isOwnerAdmin = Boolean(ownerId) && id === ownerId;
    const isRelatedAdmin =
      user.role === "admin" &&
      ((Boolean(ownerId) && userOwnerId === ownerId) ||
        (Boolean(company) && userCompany === company));
    if (!isOwnerAdmin && !isRelatedAdmin) return;

    const name =
      String(user.fullName || "").trim() ||
      String(user.name || "").trim() ||
      String(user.email || "").trim() ||
      id;
    const email = String(user.email || "").trim();
    const label = email && email !== name ? `${name} — ${email}` : name;
    const nameKey = normalize(name);
    if (!nameKey || byName.has(nameKey)) return;
    byName.set(nameKey, { id, name, label, source: "user" });
  });

  employees.forEach((employee, employeeIndex) => {
    const name = String(employee.Empleado || "").trim();
    const nameKey = normalize(name);
    const visibleInControlHorario =
      employee.amboshorarios === true || employee.calculoprecios !== true;
    if (!nameKey || !visibleInControlHorario || byName.has(nameKey)) return;

    byName.set(nameKey, {
      id: `employee:${name}`,
      name,
      label: name,
      source: "control-horario",
      employeeIndex,
    });
  });

  return Array.from(byName.values()).sort((a, b) =>
    a.label.localeCompare(b.label, "es", { sensitivity: "base" }),
  );
};
