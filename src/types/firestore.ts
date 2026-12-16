import type { MovementAccountKey } from "@/services/movimientos-fondos";

export interface EmpresaEmpleado {
  Empleado: string;
  hoursPerShift: number;
  extraAmount: number;
  ccssType: "TC" | "MT";
  accessEnabled?: boolean;
  accessUsername?: string;
  accessAccountId?: string;
  accessEmployeeId?: string;
  inheritedFromUserId?: string;
  inheritedFromUserName?: string;
  /**
   * Si es true (y amboshorarios no es true), el empleado se muestra solo en CalculoHorasPrecios
   * y se oculta del ControlHorario normal.
   */
  calculoprecios?: boolean;
  /**
   * Si es true, el empleado se muestra en ambos horarios (prioridad sobre calculoprecios).
   */
  amboshorarios?: boolean;
}

export interface Empresas {
  id?: string;
  ownerId: string;
  name: string;
  ubicacion: string;
  correoConfigEmail?: string;
  correoConfigPassword?: string;
  isActive?: boolean;
  horarioApertura?: string;
  horarioCierre?: string;
  cierreFondoVentasMinutesBeforeEnd?: number;
  cierreFondoVentasMinutesAfterEnd?: number;
  fondoMovementIntervalSeconds?: number;
  configurarHorasTurno?: boolean;
  horasTurnoD?: number;
  horasTurnoN?: number;
  mostrarInfoPago?: boolean;
  unicoCierre?: boolean;
  verificacionSistemas?: boolean;
  solicitarApertura?: boolean;
  bloquearCierre?: boolean;
  editBy?: string;
  empleados: EmpresaEmpleado[];
}

// Documento de la nueva colección "empleados" (relacionado por empresaId)
export interface Empleado {
  id?: string;
  empresaId: string;
  // opcional: para futuras reglas multi-tenant (no es requerido para relacionar con empresa)
  ownerId?: string;
  // Nombre del empleado
  Empleado: string;
  ccssType: "TC" | "MT" | "PH"; // Tipo de cotización en CCSS (Tiempo Completo, Medio Tiempo, Pago por Hora)

  // --- Datos adicionales (sección Empleados) ---
  // 1) Pago de hora en bruto
  pagoHoraBruta?: number;
  // 2) Día de contratación (guardado como YYYY-MM-DD para evitar problemas de zona horaria)
  diaContratacion?: string;
  // 3) Pagan aguinaldo
  paganAguinaldo?: string;
  // 4) Cantidad de horas que trabaja
  cantidadHorasTrabaja?: number;
  // 5) Le dan recibo de pago
  danReciboPago?: string;
  // 6) Contrato físico
  contratoFisico?: string;
  // 7) Se cuenta con espacio de comida
  espacioComida?: string;
  // 8) Se brindan vacaciones
  brindanVacaciones?: string;
  // 9) Incluido en CCSS
  incluidoCCSS?: boolean;
  // 10) Incluido en INS
  incluidoINS?: boolean;

  // Preguntas adicionales configurables
  preguntasExtra?: Array<{
    pregunta: string;
    respuesta: string;
  }>;

  createdAt?: Date;
  updatedAt?: Date;
}

export interface ProviderEntry {
  code: string;
  name: string;
  company: string;
  accountId?: MovementAccountKey;
  type?: string;
  category?: "Ingreso" | "Gasto" | "Egreso";
  /** Proveedores antiguos sin este campo se consideran activos. */
  active?: boolean;
  createdAt?: string;
  updatedAt?: string;
  correonotifi?: string;
  agent?: {
    name: string;
    phone: string;
  };
  visit?: {
    createOrderDays: Array<"D" | "L" | "M" | "MI" | "J" | "V" | "S">;
    receiveOrderDays: Array<"D" | "L" | "M" | "MI" | "J" | "V" | "S">;
    frequency: "SEMANAL" | "QUINCENAL" | "MENSUAL" | "22 DIAS";
    /**
     * Date key (ms at local midnight) that anchors the recurrence.
     * Used for non-weekly frequencies (quincenal/22 días/mensual) to decide which weeks apply.
     */
    startDateKey?: number;
  };
  /**
   * Contador de movimientos asociados al proveedor.
   * Se incrementa cada vez que se guarda un nuevo movimiento (no en ediciones).
   * Se usa para ordenar proveedores de mayor a menor frecuencia en el formulario.
   */
  movementCount?: number;
}

export interface ProductEntry {
  /**
   * Firestore doc id (and also stored in the document for compatibility with JSON exports).
   */
  id: string;
  nombre: string;
  descripcion?: string;
  pesoengramos: number;
  precio: number;
  agent?: {
    name: string;
    phone: string;
  };
  precioxgramo: number;
  createdAt?: string;
  /**
   * Kept as `updateAt` to match the existing JSON model (productos.json).
   */
  updateAt?: string;
}

export interface RecetaProductoItem {
  productId: string;
  gramos: number;
}

export interface RecetaEntry {
  /**
   * Firestore doc id (and also stored in the document for compatibility with JSON exports).
   */
  id: string;
  nombre: string;
  descripcion?: string;
  productos: RecetaProductoItem[];
  /**
   * IVA como decimal (0.13 = 13%).
   * Opcional por compatibilidad con recetas existentes.
   */
  iva?: number;
  /**
   * Margen como decimal (0.35 = 35%).
   */
  margen: number;

  /**
   * Ruta en Firebase Storage donde se guarda la imagen de la receta.
   * Ej: FoodImages/<nombreReceta>
   */
  imagePath?: string;

  /**
   * URL de descarga (getDownloadURL) de la imagen en Storage.
   */
  imageUrl?: string;
  createdAt?: string;
  /**
   * Kept as `updateAt` to match recetas.json.
   */
  updateAt?: string;
}

export interface Sorteo {
  id?: string;
  name: string;
}

export type SubscriptionStatus = "pagado" | "pendiente" | "vencido";

export interface UserSubscription {
  paymentDate: string;
  status: SubscriptionStatus;
  monthlyAmount?: number;
  lastPaidAt?: string;
  updatedAt?: Date;
}

export interface UserPermissions {
  scanner: boolean; // Escáner - Escanear códigos de barras
  calculator: boolean; // Calculadora - Calcular precios con descuentos
  converter: boolean; // Conversor - Convertir y transformar texto
  xml: boolean; // XML - Exportación / generación de XML
  cashcounter: boolean; // Contador Efectivo - Contar billetes y monedas
  recetas: boolean; // Recetas - (en mantenimiento)
  notificaciones: boolean; // Notificaciones - Acceso a notificaciones (sin tarjeta en HomeMenu)
  agregarproductosdeli: boolean; // Agregar productos deli - permiso interno (sin tarjeta)
  timingcontrol: boolean; // Control Tiempos - Registro de venta de tiempos
  controlhorario: boolean; // Control Horario - Registro de horarios de trabajo
  calculohorasprecios: boolean; // Calculo horas precios - Cálculo de horas y precios/planilla
  empleados: boolean; // Empleados - Información (próximamente)
  supplierorders: boolean; // Órdenes Proveedor - Gestión de órdenes de proveedores
  planimetria: boolean; // Planimetría - Consulta del catálogo mínimo
  reportessinpe?: boolean; // Reportes SINPE - Acceso a tarjeta y módulo
  mantenimiento: boolean; // Mantenimiento - Nueva sección de mantenimiento
  fondogeneral?: boolean; // Fondo General - Acceso a administración del fondo general
  fondogeneralBCR?: boolean; // Fondo General - Acceso a la cuenta BCR
  fondogeneralBN?: boolean; // Fondo General - Acceso a la cuenta BN
  fondogeneralBAC?: boolean; // Fondo General - Acceso a la cuenta BAC
  cajaNegra?: boolean; // Caja Negra - Manejo de dineros extra del Fondo General
  tucan?: boolean; // Tucan - Manejo de dineros extra del Fondo General
  tiempos?: boolean; // Tiempos - Manejo de dineros extra del Fondo General
  reportetiempos?: boolean; // Reporte Tiempos - Acceso a la seccion interna de reportes
  deudasInternas?: boolean; // Deudas Internas - Deudas entre empresas y personas
  registroTucan?: boolean; // Registro Tucan - Seccion independiente en mantenimiento
  registroTiempos?: boolean; // Registro Tiempos - Seccion independiente en mantenimiento
  solicitud?: boolean; // Solicitud - Permiso extra en sección de Mantenimiento
  anotaciones: boolean; // Anotaciones - Pagina en mantenimiento
  scanhistory: boolean; // Historial General de Escaneos - Ver historial completo de escaneos
  scanhistoryEmpresas?: string[]; // Empresas específicas para historial de escaneos (almacena company names)
}

export interface User {
  id?: string;
  name: string;
  nameNormalized?: string;
  // correo electrónico del usuario
  email?: string;
  // nombre completo de la persona encargada (para admins)
  fullName?: string;
  // máximo de empresas que un admin puede manejar simultáneamente
  maxCompanies?: number;
  password?: string;
  // si el usuario pertenece a un owner (para multi-tenant)
  ownerId?: string;
  // id del usuario que creó este registro
  createdById?: string;
  // Nombre de la empresa dueña asignada (espacio ownercompanie)
  ownercompanie?: string;
  role?: "admin" | "user" | "superadmin";
  isActive?: boolean;
  // Campo para marcar eliminación lógica; por defecto false
  eliminate?: boolean;
  permissions?: UserPermissions;
  accountType?: "business" | "collaborator";
  inheritedFromUserId?: string;
  collaboratorEmpresaId?: string;
  collaboratorEmployeeId?: string;
  sinpeNotificationsEnabled?: boolean;
  sinpeNotificationsPreferenceLoaded?: boolean;
  subscription?: UserSubscription;
  photoUrl?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export type AnotacionStatus = "pending" | "done" | "archived";
export type AnotacionPriority = "low" | "medium" | "high" | "urgent";

export interface Anotacion {
  id: string;
  empresa: string;
  empresaId: string;
  ownerId?: string;
  title: string;
  description: string;
  category: string;
  color: string;
  priority: AnotacionPriority;
  status: AnotacionStatus;
  creatorId: string;
  creatorName: string;
  createdAt: string;
  updatedAt: string;
  reminderAt?: string;
  archivedAt?: string;
  doneAt?: string;
}

export interface RegistroTucanRecord {
  id?: string;
  empresaId?: string;
  empresa: string;
  dateKey: number;
  fecha: string;
  hora?: string;
  saldoPaginaTucan: number;
  saldoFondoTucan: number;
  pagosHoy?: number;
  saldoSinpesRecibidos: number;
  total: number;
  motivo?: string;
  currency: "CRC";
  createdById?: string;
  createdByName?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface RegistroTiemposRecord {
  id?: string;
  empresaId?: string;
  empresa: string;
  dateKey: number;
  fecha: string;
  hora?: string;
  saldoPaginaTiempos: number;
  saldoFondoTiempos: number;
  pagosHoy?: number;
  saldoSinpesRecibidos: number;
  total: number;
  motivo?: string;
  currency: "CRC";
  createdById?: string;
  createdByName?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ScheduleEntry {
  id?: string;
  companieValue: string;
  employeeName: string;
  year: number;
  month: number;
  day: number;
  shift: string; // 'N', 'D', 'L', or empty string
  horasPorDia?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface ScanResult {
  id?: string;
  code: string;
  timestamp: Date;
  source: "mobile" | "web";
  userId?: string;
  userName?: string;
  processed: boolean;
  sessionId?: string;
  processedAt?: Date;
  productName?: string; // Optional product name for scanned codes
  ownercompanie?: string; // Owner company name/identifier assigned from mobile scanning
  hasImages?: boolean; // Indicates if the code has associated images
  codeBU?: string; // Numeric-only code extracted from photo (if available)
}

export interface CcssConfig {
  id?: string;
  ownerId: string; // ID del propietario de la configuración
  companie: companies[]; // Nombre de la empresa propietaria
  updatedAt?: Date;
}
export interface companies {
  ownerCompanie: string; // Nombre de la empresa propietaria
  mt: number; // Valor para Medio Tiempo
  tc: number; // Valor para Tiempo Completo
  valorhora: number; // Valor por hora predeterminado
  horabruta: number; // Valor por hora bruta
  pagoTotalMT?: number; // Pago total para MT
  pagoTotalTC?: number; // Pago total para TC
  pagoTotalPH?: number; // Pago total para PH (valorhora)
}

export interface FondoMovementTypeConfig {
  id?: string;
  category: "INGRESO" | "GASTO" | "EGRESO";
  name: string;
  order?: number; // Para mantener el orden de los tipos
  createdAt?: Date;
  updatedAt?: Date;
}
