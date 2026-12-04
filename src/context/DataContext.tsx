import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useAuth, getDeletedUsersTombstone, unmarkUserAsDeletedLocally, recordDeletedUserLocally } from './AuthContext';
import {
  FinancialMetricRecord,
  ProjectItem,
  MaintenanceServiceItem,
  MaterialItem,
  WorkerItem,
  WorkerCategory,
  UserProfile,
  TechnicalCostParameters,
  TechnicalAuditRecord,
  ArchivedReceipt,
  ClientItem,
  VehicleItem,
  VehicleEventItem
} from '../types';
import { BillingDetailsPayload, billingBase } from '../components/PasarAFacturadoModal';
import { changedFields, uniqueId } from '../utils/ids';
import {
  INITIAL_FINANCIAL_REPORTS,
  INITIAL_PROJECTS,
  INITIAL_MAINTENANCE_SERVICES,
  INITIAL_MATERIALS,
  INITIAL_WORKERS,
  DEFAULT_TECHNICAL_PARAMETERS,
  INITIAL_TECHNICAL_AUDIT_RECORDS,
  INITIAL_CLIENTS,
  INITIAL_VEHICLES,
  INITIAL_VEHICLE_EVENTS
} from '../data/initialData';
import {
  calculateAuditCosts,
  recalculateAllAuditRecords,
  calculateCapatazProfit,
  roundCurrency,
  isAdministrativeProfile,
  normalizeWorkerName,
  isAuthorizedWorkerOrStaff,
  AUTHORIZED_14_WORKERS_MAP,
  deduplicateWorkersList
} from '../utils/calculationUtils';
import {
  subscribeWorkers,
  saveWorkerToFirestore,
  saveWorkersBatchToFirestore,
  deleteWorkerFromFirestore,
  clearWorkersCollectionInFirestore,
  unmarkUserAsDeletedInFirestore,
  subscribeAuditRecords,
  saveAuditRecordToFirestore,
  saveAuditRecordsBatchToFirestore,
  deleteAuditRecordFromFirestore,
  clearAllAuditRecordsInFirestore,
  subscribeClients,
  saveClientToFirestore,
  saveClientsBatchToFirestore,
  deleteClientFromFirestore,
  clearAllClientsInFirestore,
  subscribeMaterials,
  saveMaterialToFirestore,
  saveMaterialsBatchToFirestore,
  deleteMaterialFromFirestore,
  clearAllMaterialsInFirestore,
  subscribeFinancialReports,
  saveFinancialReportToFirestore,
  saveFinancialReportsBatchToFirestore,
  deleteFinancialReportFromFirestore,
  subscribeTechnicalParameters,
  saveTechnicalParametersToFirestore,
  subscribeArchivedReceipts,
  saveArchivedReceiptToFirestore,
  deleteArchivedReceiptFromFirestore,
  subscribeProjects,
  saveProjectToFirestore,
  deleteProjectFromFirestore,
  subscribeMaintenanceServices,
  saveMaintenanceServiceToFirestore,
  deleteMaintenanceServiceFromFirestore,
  subscribeVehicles,
  saveVehicleToFirestore,
  saveVehiclesBatchToFirestore,
  deleteVehicleFromFirestore,
  clearAllVehiclesInFirestore,
  subscribeVehicleEvents,
  saveVehicleEventToFirestore,
  saveVehicleEventsBatchToFirestore,
  deleteVehicleEventFromFirestore,
  clearAllVehicleEventsInFirestore,
  subscribeSystemStatus,
  setSystemStatusInFirestore,
  normalizeTechnicalAuditRecord
} from '../services/firestoreSync';
import { todayLocalISO } from '../utils/dateUtils';

interface MonthlyPerformanceData {
  monthKey: string;     // e.g. "2026-01"
  monthName: string;    // e.g. "Ene"
  monthFullName: string;// e.g. "Enero 2026"
  cargado: number;
  facturado: number;
  cobrado: number;
  pendiente: number;
  efectividadCobro: number; // percentage
  count: number;
}

interface DataContextType {
  financialReports: FinancialMetricRecord[];
  projects: ProjectItem[];
  maintenanceServices: MaintenanceServiceItem[];
  materials: MaterialItem[];
  workers: WorkerItem[];
  technicalParameters: TechnicalCostParameters;
  technicalAuditRecords: TechnicalAuditRecord[];
  
  // Financial Actions
  addFinancialReport: (report: Omit<FinancialMetricRecord, 'id' | 'pendingBalance'>) => void;
  updateFinancialReport: (id: string, updates: Partial<FinancialMetricRecord>) => void;
  deleteFinancialReport: (id: string) => void;

  // Technical Cost Parameters Actions
  updateTechnicalParameters: (updates: Partial<TechnicalCostParameters>) => void;

  // Technical Audit Records Actions
  addTechnicalAuditRecord: (record: Omit<TechnicalAuditRecord, 'id' | 'remitoId' | 'logisticsCost' | 'laborDirectCost' | 'operatingCost' | 'suggestedPrice'> & { remitoId?: string }) => void;
  bulkAddTechnicalAuditRecords: (records: Partial<TechnicalAuditRecord>[]) => { added: number; skipped: number };
  bulkUpdateAuditRecordDescriptions: (updates: { id: string; description: string }[]) => Promise<number>;
  bulkPassToFacturado: (recordIds: string[], numeroFactura: string, fechaFactura: string, billing?: BillingDetailsPayload) => Promise<number>;
  updateTechnicalAuditRecord: (id: string, updates: Partial<TechnicalAuditRecord>) => void;
  deleteTechnicalAuditRecord: (id: string) => void;

  // Archived Receipts / Comprobantes Actions
  archivedReceipts: ArchivedReceipt[];
  addArchivedReceipt: (receipt: Omit<ArchivedReceipt, 'id' | 'createdAt'> & { id?: string }) => ArchivedReceipt;
  deleteArchivedReceipt: (id: string) => void;

  // Project Actions
  addProject: (project: Omit<ProjectItem, 'id'>) => void;
  updateProject: (id: string, updates: Partial<ProjectItem>) => void;
  deleteProject: (id: string) => void;

  // Maintenance Actions
  addMaintenanceService: (service: Omit<MaintenanceServiceItem, 'id'>) => void;
  updateMaintenanceService: (id: string, updates: Partial<MaintenanceServiceItem>) => void;
  deleteMaintenanceService: (id: string) => void;

  // Materials Actions
  updateMaterialStock: (id: string, newStock: number) => void;
  updateMaterial: (id: string, changes: Partial<Omit<MaterialItem, 'id'>>) => void;
  addMaterial: (material: Omit<MaterialItem, 'id' | 'lastUpdated'>) => void;
  bulkAddMaterials: (materials: Partial<MaterialItem>[]) => { added: number; updated: number };
  deleteMaterial: (id: string) => void;

  // Worker Actions
  addWorker: (worker: Omit<WorkerItem, 'id'>) => void;
  updateWorker: (id: string, updates: Partial<WorkerItem>) => void;
  deleteWorker: (id: string) => void;
  bulkAddWorkers: (workers: Omit<WorkerItem, 'id'>[], replaceAll?: boolean) => Promise<{ added: number; updated: number; total: number }>;

  // Clientes Actions (Base de Datos de Clientes)
  clients: ClientItem[];
  addClient: (client: Omit<ClientItem, 'id'> & { id?: string }) => void;
  bulkAddClients: (clients: Partial<ClientItem>[]) => { added: number; skipped: number };
  updateClient: (id: string, updates: Partial<ClientItem>) => void;
  deleteClient: (id: string) => void;

  // Flota de Vehículos & Amortización
  vehicles: VehicleItem[];
  vehicleEvents: VehicleEventItem[];
  addVehicle: (vehicle: Omit<VehicleItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => VehicleItem;
  updateVehicle: (id: string, updates: Partial<VehicleItem>) => void;
  deleteVehicle: (id: string) => void;
  bulkAddVehicles: (vehicles: Partial<VehicleItem>[]) => void;
  addVehicleEvent: (event: Omit<VehicleEventItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }) => VehicleEventItem;
  updateVehicleEvent: (id: string, updates: Partial<VehicleEventItem>) => void;
  deleteVehicleEvent: (id: string) => void;

  // Aggregated calculations
  monthlyPerformance: MonthlyPerformanceData[];
  totalCargado: number;
  totalFacturado: number;
  totalCobrado: number;
  totalPendiente: number;
  collectionRate: number; // percentage
  resetAllData: () => void;
  clearSystemToZero: (options?: {
    clearAudits?: boolean;
    clearClients?: boolean;
    clearMaterials?: boolean;
    clearFinancials?: boolean;
    clearReceipts?: boolean;
    clearVehicles?: boolean;
  }) => void;
  clearDemoDataOnly: () => Promise<void>;
}

const STORAGE_KEY = 'job_martin_bandiera_master_dataset_v1';
const ZERO_STATE_KEY = 'job_martin_bandiera_is_zero_state';

const isSystemZeroStateActive = (): boolean => {
  try {
    return localStorage.getItem(ZERO_STATE_KEY) === 'true';
  } catch {
    return false;
  }
};

const sortWorkersAlphabetically = (list: WorkerItem[]): WorkerItem[] => {
  return [...list].sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
};

const DataContext = createContext<DataContextType | undefined>(undefined);

export const DataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { users, createUser, updateUser, deleteUser, currentUser } = useAuth();

  // Production-Ready Default States: Empty collections by default so publishing never re-seeds demo data
  const [financialReports, setFinancialReports] = useState<FinancialMetricRecord[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_financials`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const [projects, setProjects] = useState<ProjectItem[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_projects`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const [maintenanceServices, setMaintenanceServices] = useState<MaintenanceServiceItem[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_maintenance`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const [materials, setMaterials] = useState<MaterialItem[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_materials`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const [workers, setWorkers] = useState<WorkerItem[]>(() => {
    const { uids: deletedUids, emails: deletedEmails, names: deletedNames } = getDeletedUsersTombstone();
    const filterAndSort = (list: WorkerItem[]) => {
      const valid = list.filter(w => {
        const em = (w.email || '').toLowerCase().trim();
        const norm = normalizeWorkerName(w.name);
        if (deletedUids.has(w.id) || (em && deletedEmails.has(em)) || (norm && deletedNames.has(norm))) return false;
        return isAuthorizedWorkerOrStaff(w);
      });
      const synchronized = valid.map(w => {
        const norm = normalizeWorkerName(w.name);
        const master = AUTHORIZED_14_WORKERS_MAP.get(norm);
        if (master) {
          return {
            ...w,
            role: master.role,
            category: master.category,
            hourlyRate: master.hourlyRate,
            capatazPercentage: master.capatazPercentage
          };
        }
        return w;
      });
      return sortWorkersAlphabetically(synchronized);
    };

    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_workers`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return filterAndSort(parsed);
      }
    } catch {}
    return filterAndSort(INITIAL_WORKERS);
  });

  const [technicalParameters, setTechnicalParameters] = useState<TechnicalCostParameters>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_tech_params`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return DEFAULT_TECHNICAL_PARAMETERS;
  });

  const [technicalAuditRecords, setTechnicalAuditRecords] = useState<TechnicalAuditRecord[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_tech_audits`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.map(normalizeTechnicalAuditRecord);
      }
    } catch {}
    return [];
  });

  const [archivedReceipts, setArchivedReceipts] = useState<ArchivedReceipt[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_archived_receipts`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const [clients, setClients] = useState<ClientItem[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_clients`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });

  const [vehicles, setVehicles] = useState<VehicleItem[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_vehicles`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return isSystemZeroStateActive() ? [] : INITIAL_VEHICLES;
  });

  const [vehicleEvents, setVehicleEvents] = useState<VehicleEventItem[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY}_vehicle_events`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return isSystemZeroStateActive() ? [] : INITIAL_VEHICLE_EVENTS;
  });

  // Real-time Firestore Cloud Synchronization (Strictly without auto-seeding demo data on publish)
  useEffect(() => {
    let isMounted = true;

    // 1. System zero-state flag in cloud
    const unsubStatus = subscribeSystemStatus(status => {
      if (!isMounted) return;
      if (status.isZeroState) {
        try {
          localStorage.setItem(ZERO_STATE_KEY, 'true');
        } catch {}
      }
    });

    // 2. Workers synchronization: Cloud-authoritative from Firestore
    const unsubWorkers = subscribeWorkers(remoteWorkers => {
      if (!isMounted) return;
      const { uids: deletedUids, emails: deletedEmails, names: deletedNames } = getDeletedUsersTombstone();

      let activeList: WorkerItem[] = [];

      if (remoteWorkers && remoteWorkers.length > 0) {
        // Cloud-authoritative: populate strictly from live Firestore state
        activeList = remoteWorkers.filter(w => {
          if (!w || !w.name) return false;
          const em = (w.email || '').toLowerCase().trim();
          const norm = normalizeWorkerName(w.name);
          if (deletedUids.has(w.id) || (em && deletedEmails.has(em)) || (norm && deletedNames.has(norm))) return false;
          return true;
        });
      }
      // Empty database = empty list. Demo workers are no longer injected.

      const deduplicated = deduplicateWorkersList(activeList);
      const validWorkers = sortWorkersAlphabetically(
        deduplicated.map(w => {
          const norm = normalizeWorkerName(w.name);
          const master = AUTHORIZED_14_WORKERS_MAP.get(norm);
          if (master) {
            return {
              ...w,
              role: w.role || master.role,
              category: w.category || master.category,
              hourlyRate: (w.hourlyRate !== undefined && w.hourlyRate > 0) ? w.hourlyRate : master.hourlyRate,
              capatazPercentage: (w.capatazPercentage !== undefined) ? w.capatazPercentage : master.capatazPercentage
            };
          }
          return w;
        })
      );

      setWorkers(validWorkers);
      try {
        localStorage.setItem(`${STORAGE_KEY}_workers`, JSON.stringify(validWorkers));
      } catch {}
    });

    // 3. Technical audit records (remitos): the database is authoritative, an empty result means empty (never re-seed from cache)
    const unsubAudits = subscribeAuditRecords(remoteAudits => {
      if (!isMounted) return;
      const list = remoteAudits || [];
      setTechnicalAuditRecords(list);
      try {
        localStorage.setItem(`${STORAGE_KEY}_tech_audits`, JSON.stringify(list));
      } catch {}
    });

    // 4. Clients: the database is authoritative, an empty result means empty (never re-seed from cache)
    const unsubClients = subscribeClients(remoteClients => {
      if (!isMounted) return;
      const list = remoteClients || [];
      setClients(list);
      try {
        localStorage.setItem(`${STORAGE_KEY}_clients`, JSON.stringify(list));
      } catch {}
    });

    // 5. Materials: the database is authoritative, an empty result means empty (never re-seed from cache)
    const unsubMaterials = subscribeMaterials(remoteMaterials => {
      if (!isMounted) return;
      const list = remoteMaterials || [];
      setMaterials(list);
      try {
        localStorage.setItem(`${STORAGE_KEY}_materials`, JSON.stringify(list));
      } catch {}
    });

    // 6. Financial reports: the database is authoritative, an empty result means empty (never re-seed from cache)
    const unsubFinancials = subscribeFinancialReports(remoteFinancials => {
      if (!isMounted) return;
      const list = remoteFinancials || [];
      setFinancialReports(list);
      try {
        localStorage.setItem(`${STORAGE_KEY}_financials`, JSON.stringify(list));
      } catch {}
    });

    // 7. Technical Cost Parameters in cloud
    const unsubParams = subscribeTechnicalParameters(remoteParams => {
      if (!isMounted) return;
      if (remoteParams && remoteParams.dieselPrice) {
        setTechnicalParameters(remoteParams);
        try {
          localStorage.setItem(`${STORAGE_KEY}_tech_params`, JSON.stringify(remoteParams));
        } catch {}
      }
    });

    // 8. Archived receipts: the database is authoritative, an empty result means empty (never re-seed from cache)
    const unsubReceipts = subscribeArchivedReceipts(remoteReceipts => {
      if (!isMounted) return;
      const list = remoteReceipts || [];
      setArchivedReceipts(list);
      try {
        localStorage.setItem(`${STORAGE_KEY}_archived_receipts`, JSON.stringify(list));
      } catch {}
    });

    // 9. Projects: the database is authoritative, an empty result means empty (never re-seed from cache)
    const unsubProjects = subscribeProjects(remoteProjects => {
      if (!isMounted) return;
      const list = remoteProjects || [];
      setProjects(list);
      try {
        localStorage.setItem(`${STORAGE_KEY}_projects`, JSON.stringify(list));
      } catch {}
    });

    // 10. Maintenance services: the database is authoritative, an empty result means empty (never re-seed from cache)
    const unsubMaintenance = subscribeMaintenanceServices(remoteServices => {
      if (!isMounted) return;
      const list = remoteServices || [];
      setMaintenanceServices(list);
      try {
        localStorage.setItem(`${STORAGE_KEY}_maintenance`, JSON.stringify(list));
      } catch {}
    });

    // 11. Vehicles: the database is authoritative, an empty result means empty (never re-seed from cache)
    const unsubVehicles = subscribeVehicles(remoteVehicles => {
      if (!isMounted) return;
      const list = remoteVehicles || [];
      setVehicles(list);
      try {
        localStorage.setItem(`${STORAGE_KEY}_vehicles`, JSON.stringify(list));
      } catch {}
    });

    // 12. Vehicle events: the database is authoritative, an empty result means empty (never re-seed from cache)
    const unsubVehicleEvents = subscribeVehicleEvents(remoteEvents => {
      if (!isMounted) return;
      const list = remoteEvents || [];
      setVehicleEvents(list);
      try {
        localStorage.setItem(`${STORAGE_KEY}_vehicle_events`, JSON.stringify(list));
      } catch {}
    });

    return () => {
      isMounted = false;
      unsubStatus();
      unsubWorkers();
      unsubAudits();
      unsubClients();
      unsubMaterials();
      unsubFinancials();
      unsubParams();
      unsubReceipts();
      unsubProjects();
      unsubMaintenance();
      unsubVehicles();
      unsubVehicleEvents();
    };
  }, []);

  // Keep administrative staff synchronized with users from AuthContext (RBAC database integration)
  // Ensures administrative users (Gastón, Romina, Juan Pablo) appear under Administrativo in workers
  // WITHOUT resurrecting deleted field workers or overriding Firestore workers state.
  useEffect(() => {
    if (!users || users.length === 0) return;
    setWorkers(prevWorkers => {
      const { uids: deletedUids, emails: deletedEmails, names: deletedNames } = getDeletedUsersTombstone();

      // Only pull users who are designated as Administrative / Management
      const administrativeUsers = users.filter(u => {
        if (!u) return false;
        const em = (u.email || '').toLowerCase().trim();
        const uNorm = normalizeWorkerName(u.displayName);
        if (deletedUids.has(u.uid) || (em && deletedEmails.has(em)) || (uNorm && deletedNames.has(uNorm))) return false;
        return isAdministrativeProfile(u) || u.category === 'Administrativo' || u.isAdministrative || ['SuperAdmin', 'Owner', 'Gerente', 'Admin'].includes(u.role);
      });

      // Filter existing workers to ensure no tombstone records remain
      const cleanPrev = prevWorkers.filter(w => {
        const wEmail = (w.email || '').toLowerCase().trim();
        const wNorm = normalizeWorkerName(w.name);
        if (deletedUids.has(w.id)) return false;
        if (wEmail && deletedEmails.has(wEmail)) return false;
        if (wNorm && deletedNames.has(wNorm)) return false;
        return true;
      });

      // Check which administrative users are missing from workers
      const missingAdmWorkers: WorkerItem[] = [];
      administrativeUsers.forEach(u => {
        const uNorm = normalizeWorkerName(u.displayName);
        const uEmail = (u.email || '').toLowerCase().trim();
        const alreadyExists = cleanPrev.some(
          w => w.id === u.uid ||
               (uEmail && (w.email || '').toLowerCase().trim() === uEmail) ||
               (uNorm && normalizeWorkerName(w.name) === uNorm)
        );

        if (!alreadyExists) {
          missingAdmWorkers.push({
            id: u.uid.startsWith('usr_') ? `WRK-${u.uid.replace('usr_', '').toUpperCase()}` : u.uid,
            name: u.displayName.replace(/\s*\(Administración\)\s*/i, '').trim(),
            role: u.role,
            category: 'Administrativo',
            isAdministrative: true,
            specialty: u.specialty || 'Administración & Gestión',
            cargo: u.cargo || u.specialty || 'Personal Administrativo / Gestión',
            email: u.email,
            phone: u.phone || '',
            active: u.active !== false,
            assignedProjectsCount: 1,
            salaryMonthly: u.salaryMonthly || 1200000,
            hourlyRate: 0,
            cuadrilla: u.cuadrilla || 'Administración Central'
          });
        }
      });

      if (missingAdmWorkers.length === 0 && cleanPrev.length === prevWorkers.length) {
        return prevWorkers;
      }

      const deduplicated = deduplicateWorkersList([...cleanPrev, ...missingAdmWorkers]);
      const combined = sortWorkersAlphabetically(deduplicated);
      try {
        localStorage.setItem(`${STORAGE_KEY}_workers`, JSON.stringify(combined));
      } catch {}
      return combined;
    });
  }, [users]);

  // Persist changes
  useEffect(() => {
    try {
      localStorage.setItem(`${STORAGE_KEY}_financials`, JSON.stringify(financialReports));
      localStorage.setItem(`${STORAGE_KEY}_projects`, JSON.stringify(projects));
      localStorage.setItem(`${STORAGE_KEY}_maintenance`, JSON.stringify(maintenanceServices));
      localStorage.setItem(`${STORAGE_KEY}_materials`, JSON.stringify(materials));
      localStorage.setItem(`${STORAGE_KEY}_workers`, JSON.stringify(workers));
      localStorage.setItem(`${STORAGE_KEY}_tech_params`, JSON.stringify(technicalParameters));
      localStorage.setItem(`${STORAGE_KEY}_tech_audits`, JSON.stringify(technicalAuditRecords));
      localStorage.setItem(`${STORAGE_KEY}_archived_receipts`, JSON.stringify(archivedReceipts));
      localStorage.setItem(`${STORAGE_KEY}_clients`, JSON.stringify(clients));
    } catch {}
  }, [financialReports, projects, maintenanceServices, materials, workers, technicalParameters, technicalAuditRecords, archivedReceipts, clients]);

  // Update Technical Parameters (Saved for new remitos; existing historical remitos remain immutable)
  const updateTechnicalParameters = (updates: Partial<TechnicalCostParameters>) => {
    setTechnicalParameters(prev => {
      const updated: TechnicalCostParameters = {
        ...prev,
        ...updates,
        lastUpdated: todayLocalISO()
      };
      saveTechnicalParametersToFirestore(updated).catch(() => {});
      // Note: Existing historical remitos are strictly preserved and never mutated automatically
      return updated;
    });
  };

  // Technical Audit Records Actions
  // Costs, suggested price and capataz commission for a remito (shared by manual entry and field app records).
  const priceAuditRecord = (
    recordInput: Omit<TechnicalAuditRecord, 'id' | 'remitoId' | 'logisticsCost' | 'laborDirectCost' | 'operatingCost' | 'suggestedPrice'>,
    id: string,
    remitoId: string
  ): TechnicalAuditRecord => {
    const costs = calculateAuditCosts(technicalParameters, {
      hoursWorked: recordInput.hoursWorked,
      travelHours: recordInput.travelHours,
      viajes: recordInput.viajes,
      distanceKm: recordInput.distanceKm,
      isGuardia: recordInput.isGuardia,
      guardiaType: recordInput.guardiaType,
      guardiaMode: recordInput.guardiaMode,
      guardiaAmount: recordInput.guardiaAmount,
      guardiaSubtype: recordInput.guardiaSubtype,
      marginPercentage: recordInput.marginPercentage,
      helpersCount: recordInput.helpers?.length || 0,
      materialsCost: recordInput.materialsCost || 0,
      leadTechName: recordInput.leadTech,
      helperNames: recordInput.helpers,
      teamMembers: recordInput.teamMembers,
      workers,
      users
    });

    const effectiveSemaforo = recordInput.semaforo || (
      recordInput.status === 'Cobrado' ? 'verde' :
      recordInput.status === 'Facturado' ? 'naranja' :
      'rojo'
    );

    // Capataz commission calculation strictly on Costo de Servicio / M.O. Directa
    const hasNoCap = !recordInput.leadTech || recordInput.leadTech.trim() === '' || recordInput.leadTech.toLowerCase() === 'sin capataz';
    const matchedWorker = (!hasNoCap && recordInput.leadTech) ? workers.find(w => w.name.toLowerCase() === recordInput.leadTech.toLowerCase()) : undefined;
    const matchedUser = (!hasNoCap && recordInput.leadTech) ? users.find(u => u.displayName.toLowerCase() === recordInput.leadTech.toLowerCase()) : undefined;

    const isCapatazLead = !hasNoCap && Boolean(
      recordInput.leadTech.toLowerCase().includes('capataz') ||
      matchedWorker?.role === 'Capataz' ||
      matchedUser?.role === 'Capataz'
    );

    const configuredCapatazPct = matchedWorker?.capatazPercentage ?? matchedUser?.capatazPercentage ?? 10;

    const capatazCommissionPct = hasNoCap
      ? undefined
      : (recordInput.capatazCommissionPct !== undefined
          ? recordInput.capatazCommissionPct
          : (isCapatazLead ? configuredCapatazPct : undefined));
    const capatazProfit = hasNoCap
      ? undefined
      : (recordInput.capatazProfit !== undefined
          ? recordInput.capatazProfit
          : (capatazCommissionPct !== undefined ? calculateCapatazProfit(costs.laborDirectCost, capatazCommissionPct) : undefined));

    return {
      ...recordInput,
      id,
      remitoId,
      semaforo: effectiveSemaforo,
      logisticsCost: costs.logisticsCost,
      fuelCost: recordInput.fuelCost ?? costs.fuelCost,
      seguroCost: recordInput.seguroCost ?? costs.seguroCost,
      amortizacionCost: recordInput.amortizacionCost ?? costs.amortizacionCost,
      laborDirectCost: costs.laborDirectCost,
      operatingCost: costs.operatingCost,
      techPay: costs.techPay,
      helperPay: costs.helperPay,
      suggestedPrice: costs.suggestedPrice,
      billedPrice: recordInput.billedPrice > 0 ? recordInput.billedPrice : costs.suggestedPrice,
      // Margin in $, so Logística + M.O. + Materiales + Honorarios adds up to the price in every view.
      honorarios: recordInput.honorarios ?? Math.max(
        0,
        roundCurrency(
          (recordInput.billedPrice > 0 ? recordInput.billedPrice : costs.suggestedPrice) -
            (costs.logisticsCost + costs.techPay + costs.helperPay + (recordInput.materialsCost || 0))
        )
      ),
      collectedPrice: recordInput.status === 'Cobrado' ? (recordInput.billedPrice || costs.suggestedPrice) : (recordInput.collectedPrice || 0),
      capatazCommissionPct,
      capatazProfit
    };
  };

  // Remitos loaded from the field app arrive without amounts. Price them once an
  // administrator's session (which can read rates and parameters) has the data loaded.
  const pricingInFlight = useRef<Set<string>>(new Set());
  useEffect(() => {
    const isAdminViewer = ['SuperAdmin', 'Owner', 'Gerente', 'Admin'].includes(currentUser?.role || '');
    if (!isAdminViewer || workers.length === 0) return;
    const pendingRecords = technicalAuditRecords.filter(r => r.costosPendientes && !pricingInFlight.current.has(r.id));
    if (pendingRecords.length === 0) return;
    const priced = pendingRecords.map(rec => {
      pricingInFlight.current.add(rec.id);
      const materialsCost = (rec.fieldMaterials || []).reduce((acc, m) => {
        const match = materials.find(x => x.name.toLowerCase() === m.name.toLowerCase());
        return acc + (match ? match.unitPrice * m.qty : 0);
      }, 0);
      const { id, remitoId, ...rest } = rec;
      return {
        ...priceAuditRecord({ ...rest, honorarios: undefined, materialsCost, billedPrice: 0, collectedPrice: 0 }, id, remitoId),
        costosPendientes: false
      };
    });
    const byId = new Map(priced.map(r => [r.id, r]));
    setTechnicalAuditRecords(prev => prev.map(r => byId.get(r.id) || r));
    // Write only what pricing computed: the phone may have edited or transferred the
    // remito meanwhile, and a full copy from this session would undo that.
    const original = new Map(pendingRecords.map(r => [r.id, r as unknown as Record<string, unknown>]));
    const patches = priced.map(r => {
      const before = original.get(r.id) || {};
      const patch: Record<string, unknown> = { id: r.id, costosPendientes: false };
      Object.entries(r).forEach(([key, value]) => {
        if (typeof value === 'number' && value !== before[key]) patch[key] = value;
      });
      return patch as unknown as TechnicalAuditRecord;
    });
    saveAuditRecordsBatchToFirestore(patches).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [technicalAuditRecords, currentUser?.role, workers, materials, technicalParameters]);

  const addTechnicalAuditRecord = (recordInput: Omit<TechnicalAuditRecord, 'id' | 'remitoId' | 'logisticsCost' | 'laborDirectCost' | 'operatingCost' | 'suggestedPrice'> & { remitoId?: string }) => {
    // Unique across devices: remitos may be created offline on several phones at once.
    const id = uniqueId('AUD');
    
    let remitoId = recordInput.remitoId;
    if (!remitoId) {
      const year = new Date().getFullYear();
      const existingNums = technicalAuditRecords.map(r => {
        const match = (r.remitoId || '').match(new RegExp(`#?(\\d+)-${year}`));
        return match ? parseInt(match[1], 10) : 0;
      });
      const maxNum = existingNums.length > 0 ? Math.max(...existingNums, year === 2026 ? 379 : 0) : (year === 2026 ? 379 : 0);
      remitoId = `#${maxNum + 1}-${year}`;
    }

    const newRecord = priceAuditRecord(recordInput, id, remitoId);

    setTechnicalAuditRecords(prev => [newRecord, ...prev]);
    saveAuditRecordToFirestore(newRecord).catch(() => {});

    // Also sync to maintenanceServices so services view reflects it immediately
    const maintenanceServiceItem: MaintenanceServiceItem = {
      id: `MNT-${id}`,
      code: remitoId,
      title: `${recordInput.workPoint || 'Mantenimiento Electromecánico'}`,
      client: recordInput.clientName,
      assetType: 'Pozo de Agua',
      priority: recordInput.isGuardia ? 'Urgente' : 'Alta',
      status: recordInput.status === 'Cobrado' ? 'Finalizado' : recordInput.status === 'Facturado' ? 'En Curso' : 'Pendiente',
      assignedTech: recordInput.leadTech || 'Martin Bandiera',
      scheduledDate: recordInput.date,
      estimatedCost: newRecord.operatingCost,
      actualCost: newRecord.operatingCost,
      billedAmount: newRecord.billedPrice,
      collectedAmount: newRecord.collectedPrice,
      notes: `Remito ${remitoId}. ${recordInput.description || ''}. Ayudantes: ${(recordInput.helpers || []).join(', ')}`,
      tenantId: 'tenant_bandiera_hq'
    };
    setMaintenanceServices(prev => [maintenanceServiceItem, ...prev]);

    // Automatically sync with financialReports so Dashboard and Charts reflect the new work immediately!
    const period = recordInput.date ? recordInput.date.slice(0, 7) : '2026-09';
    const monthNames: Record<string, string> = {
      '2026-01': 'Enero 2026',
      '2026-02': 'Febrero 2026',
      '2026-03': 'Marzo 2026',
      '2026-04': 'Abril 2026',
      '2026-05': 'Mayo 2026',
      '2026-06': 'Junio 2026',
      '2026-07': 'Julio 2026',
      '2026-08': 'Agosto 2026',
      '2026-09': 'Septiembre 2026',
      '2026-10': 'Octubre 2026',
      '2026-11': 'Noviembre 2026',
      '2026-12': 'Diciembre 2026'
    };

    const finReport: FinancialMetricRecord = {
      id: `REP-${id}`,
      period,
      periodLabel: monthNames[period] || period,
      clientName: recordInput.clientName,
      projectName: `${recordInput.workPoint || 'Servicio Técnico'} (${remitoId})`,
      code: remitoId,
      cargado: newRecord.operatingCost,
      facturado: newRecord.billedPrice,
      cobrado: newRecord.collectedPrice,
      pendingBalance: Math.max(0, newRecord.billedPrice - newRecord.collectedPrice),
      status: newRecord.status === 'Cobrado' ? 'Cobrado' : newRecord.status === 'Facturado' ? 'Facturado Parcial' : 'En Gestión',
      date: recordInput.date,
      category: 'Mantenimiento',
      createdBy: recordInput.leadTech || 'admin@bandiera.com',
      notes: `${recordInput.description || ''} ${recordInput.isGuardia ? '[TRABAJO DE GUARDIA]' : ''}`
    };

    setFinancialReports(prev => [finReport, ...prev]);
  };

  const updateTechnicalAuditRecord = (id: string, updates: Partial<TechnicalAuditRecord>) => {
    setTechnicalAuditRecords(prev => {
      const newRecords = prev.map(item => {
        if (item.id === id) {
          const updated = { ...item, ...updates };
          // Going back from an invoice: the remito no longer has one.
          const leavesInvoice = (updates.status === 'Cargado' || updates.status === 'Pasado') && (item.status === 'Facturado' || item.status === 'Cobrado');
          if (leavesInvoice && updates.numeroFactura === undefined) {
            updated.numeroFactura = '';
            updated.fechaFactura = '';
            updated.montoBaseRemito = 0;
            updated.recargo7Pct = 0;
            updated.ivaAmount = 0;
            updated.totalFacturado = 0;
          }
          // No longer collected: the payment goes away with the status.
          if (item.status === 'Cobrado' && updates.status && updates.status !== 'Cobrado') {
            updated.collectedPrice = 0;
            updated.fechaCobro = '';
            updated.paymentMethods = [];
            updated.retencionIVA = 0;
            updated.retencionIIBB = 0;
            updated.retencionGanancias = 0;
          }
          if (updates.status === 'Cobrado' && !updates.collectedPrice) {
            updated.collectedPrice = updated.billedPrice;
            if (!updates.semaforo) updated.semaforo = 'verde';
          } else if (updates.status === 'Facturado' && !updates.semaforo) {
            updated.semaforo = 'naranja';
          } else if (updates.status === 'Pasado') {
            if (!updates.semaforo) updated.semaforo = 'naranja';
          } else if (updates.status === 'Cargado') {
            if (updates.collectedPrice === undefined) {
              updated.collectedPrice = 0;
            }
            if (!updates.semaforo) updated.semaforo = 'rojo';
          }

          // Auto-recalculate operator costs by hour if hoursWorked or team changed without explicit cost override.
          // The margin does not change labor: recalculating on it would undo a labor cost set by hand.
          if ((updates.hoursWorked !== undefined || updates.isGuardia !== undefined || updates.guardiaType !== undefined || updates.guardiaMode !== undefined || updates.guardiaAmount !== undefined || updates.leadTech !== undefined || updates.helpers !== undefined) && updates.laborDirectCost === undefined) {
            const reCalc = calculateAuditCosts(technicalParameters, {
              hoursWorked: updated.hoursWorked ?? 4,
              travelHours: updated.travelHours ?? 1,
              viajes: updated.viajes,
              distanceKm: updated.distanceKm ?? 0,
              isGuardia: Boolean(updated.isGuardia),
              guardiaType: updated.guardiaType,
              guardiaMode: updated.guardiaMode,
              guardiaAmount: updated.guardiaAmount,
              guardiaSubtype: updated.guardiaSubtype,
              marginPercentage: updated.marginPercentage,
              helpersCount: updated.helpers?.length || 0,
              materialsCost: updated.materialsCost || 0,
              leadTechName: updated.leadTech,
              helperNames: updated.helpers,
              teamMembers: updated.teamMembers,
              workers,
              users
            });
            updated.techPay = reCalc.techPay;
            updated.helperPay = reCalc.helperPay;
            updated.laborDirectCost = reCalc.laborDirectCost;
            if (updates.suggestedPrice === undefined) {
              updated.suggestedPrice = reCalc.suggestedPrice;
            }
          }

          // Always ensure operatingCost is consistent: Logistics + Labor + Materials
          if (updates.operatingCost === undefined && (updates.materialsCost !== undefined || updates.laborDirectCost !== undefined || updates.logisticsCost !== undefined || updates.hoursWorked !== undefined)) {
            updated.operatingCost = roundCurrency((Number(updated.logisticsCost) || 0) + (Number(updated.laborDirectCost) || 0) + (Number(updated.materialsCost) || 0));
          }

          // A cost changed on a remito not invoiced yet: its price follows
          // Logística + M.O. Capataz + M.O. Ayudante + Materiales + Honorarios, unless this same update sets the price.
          const invoiced = updated.status === 'Facturado' || updated.status === 'Cobrado';
          const costChanged = ['logisticsCost', 'techPay', 'helperPay', 'materialsCost', 'honorarios', 'hoursWorked', 'viajes', 'distanceKm', 'teamMembers', 'helpers', 'leadTech']
            .some(k => k in updates);
          if (!invoiced && costChanged && updates.billedPrice === undefined && updated.honorarios !== undefined && updated.honorarios !== null && !isNaN(Number(updated.honorarios))) {
            const remitoTotal = roundCurrency(
              (Number(updated.logisticsCost) || 0) +
              (Number(updated.techPay) || 0) +
              (Number(updated.helperPay) || 0) +
              (Number(updated.materialsCost) || 0) +
              Number(updated.honorarios)
            );
            updated.billedPrice = remitoTotal;
            updated.suggestedPrice = remitoTotal;
          }

          // Compute Capataz profit strictly on COSTO DE SERVICIO (laborDirectCost)
          const hasNoCapLead = !updated.leadTech || updated.leadTech.trim() === '' || updated.leadTech.toLowerCase() === 'sin capataz';
          const isCapLead = !hasNoCapLead && Boolean(
            updated.leadTech.toLowerCase().includes('capataz') ||
            workers.some(w => w.name.toLowerCase() === updated.leadTech.toLowerCase() && (w.role === 'Capataz' || w.category === 'Capataz')) ||
            users.some(u => u.displayName.toLowerCase() === updated.leadTech.toLowerCase() && (u.role === 'Capataz' || (u as any).category === 'Capataz'))
          );

          if (hasNoCapLead || !isCapLead) {
            updated.capatazCommissionPct = undefined;
            updated.capatazProfit = undefined;
          } else {
            const commissionPct = updated.capatazCommissionPct !== undefined ? updated.capatazCommissionPct : (item.capatazCommissionPct || 10);
            updated.capatazProfit = calculateCapatazProfit(updated.laborDirectCost, commissionPct);
          }

          return updated;
        }
        return item;
      });

      const updatedRecord = newRecords.find(r => r.id === id);
      if (updatedRecord) {
        // Only what changed: a full copy from this screen could undo somebody else's edit.
        saveAuditRecordToFirestore(changedFields(prev.find(r => r.id === id), updatedRecord)).catch(() => {});
        setFinancialReports(finReports =>
          finReports.map(f => {
            if (f.code === updatedRecord.remitoId || f.id === `REP-${updatedRecord.id}`) {
              return {
                ...f,
                status: updatedRecord.status === 'Cobrado' ? 'Cobrado' : (updatedRecord.status === 'Facturado' || updatedRecord.status === 'Pasado') ? 'Facturado Parcial' : 'En Gestión',
                cargado: updatedRecord.operatingCost,
                facturado: updatedRecord.billedPrice,
                cobrado: updatedRecord.collectedPrice || 0,
                pendingBalance: Math.max(0, updatedRecord.billedPrice - (updatedRecord.collectedPrice || 0))
              };
            }
            return f;
          })
        );
      }

      return newRecords;
    });
  };

  const bulkAddTechnicalAuditRecords = (recordsInput: Partial<TechnicalAuditRecord>[]): { added: number; skipped: number } => {
    // Imported remitos continue the R-IMP numbering; a number already used belongs to another remito.
    const usedNumbers = new Set(technicalAuditRecords.map(r => r.remitoId));
    let nextImp = technicalAuditRecords.reduce((max, r) => {
      const match = (r.remitoId || '').match(/^R-IMP-(\d+)$/);
      return match ? Math.max(max, parseInt(match[1], 10)) : max;
    }, 999) + 1;

    // The same remito (number, or paper and client) is not loaded twice.
    const norm = (v?: string) => (v || '').toLowerCase().trim();
    const keysOf = (r: Partial<TechnicalAuditRecord>) => {
      const papel = norm(r.remitoPapel);
      return [
        r.remitoId ? `n|${norm(r.remitoId)}|${norm(r.clientName)}` : '',
        papel && papel !== '-' ? `p|${papel}|${norm(r.clientName)}` : '',
        !r.remitoId && !papel ? `d|${r.date}|${norm(r.clientName)}|${norm(r.description)}|${r.billedPrice || 0}` : ''
      ].filter(Boolean);
    };
    const known = new Set<string>();
    technicalAuditRecords.forEach(r => {
      keysOf(r).forEach(k => known.add(k));
      known.add(`d|${r.date}|${norm(r.clientName)}|${norm(r.description)}|${r.billedPrice || 0}`);
    });

    const formatted: TechnicalAuditRecord[] = [];
    let skipped = 0;
    recordsInput.forEach(rec => {
      const keys = keysOf(rec);
      if (keys.some(k => known.has(k))) {
        skipped++;
        return;
      }
      keys.forEach(k => known.add(k));

      const id = rec.id || uniqueId('AUD-IMP');
      const remitoId = rec.remitoId && !usedNumbers.has(rec.remitoId) ? rec.remitoId : `R-IMP-${nextImp++}`;
      usedNumbers.add(remitoId);

      const costs = calculateAuditCosts(
        technicalParameters,
        {
          hoursWorked: rec.hoursWorked ?? 0,
          travelHours: rec.travelHours ?? 0,
          viajes: rec.viajes,
          distanceKm: rec.distanceKm ?? 0,
          materialsCost: rec.materialsCost ?? 0,
          isGuardia: rec.isGuardia ?? false,
          guardiaType: rec.guardiaType ?? 'NO_GUARDIA',
          helpersCount: rec.helpers?.length ?? 0,
          leadTechName: rec.leadTech,
          helperNames: rec.helpers,
          workers,
          users
        }
      );

      const status = rec.status || 'Cargado';
      // Costs come from the file, or are calculated only when the file gives hours or distance.
      const logisticsCost = rec.logisticsCost ?? (rec.distanceKm ? costs.logisticsCost : 0);
      const techPay = rec.laborDirectCost ?? (rec.hoursWorked ? costs.techPay : 0);
      const helperPay = rec.laborDirectCost !== undefined ? 0 : rec.hoursWorked ? costs.helperPay : 0;
      const laborDirectCost = roundCurrency(techPay + helperPay);
      const materialsCost = rec.materialsCost ?? 0;
      const operatingCost = roundCurrency(logisticsCost + laborDirectCost + materialsCost);
      const defaultMargin = technicalParameters.defaultMarginPercentage ?? 35;
      const price = rec.billedPrice && rec.billedPrice > 0 ? rec.billedPrice : roundCurrency(operatingCost * (1 + defaultMargin / 100));
      const honorarios = Math.max(0, roundCurrency(price - operatingCost));

      formatted.push({
        id,
        remitoId,
        remitoPapel: rec.remitoPapel,
        date: rec.date || todayLocalISO(),
        clientName: rec.clientName || 'Cliente Importado',
        siteLocation: rec.siteLocation || 'Mendoza / Valle de Uco',
        workPoint: rec.workPoint || 'Pozo / Instalación',
        isGuardia: rec.isGuardia || false,
        guardiaType: rec.guardiaType || 'NO_GUARDIA',
        hoursWorked: rec.hoursWorked ?? 0,
        travelHours: rec.travelHours ?? 0,
        distanceKm: rec.distanceKm ?? 0,
        horaEntrada: rec.horaEntrada || '',
        horaSalida: rec.horaSalida || '',
        logisticsCost,
        laborDirectCost,
        operatingCost,
        materialsCost,
        materialsDetails: rec.materialsDetails,
        description: rec.description || 'Trabajos importados desde Excel',
        honorarios,
        marginPercentage: operatingCost > 0 ? Math.round((honorarios / operatingCost) * 100) : 0,
        suggestedPrice: price,
        billedPrice: price,
        collectedPrice: status === 'Cobrado' ? price : 0,
        helperPay,
        techPay,
        leadTech: rec.leadTech || '',
        helpers: rec.helpers || [],
        status,
        semaforo: status === 'Cobrado' ? 'verde' : status === 'Facturado' || status === 'Pasado' ? 'naranja' : 'rojo',
        numeroFactura: rec.numeroFactura,
        fechaFactura: rec.fechaFactura,
        fechaCobro: rec.fechaCobro,
        retencionIVA: rec.retencionIVA || 0,
        retencionIIBB: rec.retencionIIBB || 0,
        retencionGanancias: rec.retencionGanancias || 0
      });
    });

    setTechnicalAuditRecords(prev => [...formatted, ...prev]);
    saveAuditRecordsBatchToFirestore(formatted).catch(() => {});
    return { added: formatted.length, skipped };
  };

  const bulkUpdateAuditRecordDescriptions = async (updates: { id: string; description: string }[]): Promise<number> => {
    if (updates.length === 0) return 0;
    const updateMap = new Map(updates.map(u => [u.id, u.description]));
    
    let updatedRecords: TechnicalAuditRecord[] = [];
    setTechnicalAuditRecords(prev => {
      const next = prev.map(rec => {
        if (updateMap.has(rec.id)) {
          return {
            ...rec,
            description: updateMap.get(rec.id)!
          };
        }
        return rec;
      });
      updatedRecords = next
        .filter(r => updateMap.has(r.id))
        .map(r => ({ id: r.id, description: r.description }) as TechnicalAuditRecord);
      try {
        localStorage.setItem(`${STORAGE_KEY}_tech_audits`, JSON.stringify(next));
      } catch {}
      return next;
    });

    if (updatedRecords.length > 0) {
      await saveAuditRecordsBatchToFirestore(updatedRecords);
    }
    return updatedRecords.length;
  };

  const bulkPassToFacturado = async (
    recordIds: string[],
    numeroFactura: string,
    fechaFactura: string,
    billing?: BillingDetailsPayload
  ): Promise<number> => {
    if (recordIds.length === 0) return 0;
    const idSet = new Set(recordIds);
    const targets = technicalAuditRecords.filter(r => idSet.has(r.id));
    const baseSum = targets.reduce((acc, r) => acc + billingBase(r), 0);

    // One invoice covers several remitos: each keeps its share of the base, 7%, IVA and total.
    const assigned = { base: 0, recargo: 0, iva: 0, total: 0 };
    const updatedRecords: TechnicalAuditRecord[] = targets.map((rec, index) => {
      const updated: TechnicalAuditRecord = {
        ...rec,
        status: 'Facturado',
        semaforo: 'naranja',
        numeroFactura,
        fechaFactura,
        billedPrice: billingBase(rec)
      };
      if (!billing) return updated;
      const isLast = index === targets.length - 1;
      const share = baseSum > 0 ? billingBase(rec) / baseSum : 1 / targets.length;
      const portion = (total: number, done: number) => (isLast ? roundCurrency(total - done) : roundCurrency(total * share));
      updated.montoBaseRemito = portion(billing.montoBaseRemitos, assigned.base);
      updated.recargo7Pct = portion(billing.recargo7Pct, assigned.recargo);
      updated.ivaPct = billing.ivaPct;
      updated.ivaAmount = portion(billing.ivaAmount, assigned.iva);
      updated.totalFacturado = portion(billing.totalFacturado, assigned.total);
      updated.billedPrice = updated.montoBaseRemito;
      assigned.base += updated.montoBaseRemito;
      assigned.recargo += updated.recargo7Pct;
      assigned.iva += updated.ivaAmount;
      assigned.total += updated.totalFacturado;
      return updated;
    });

    const byId = new Map(updatedRecords.map(r => [r.id, r]));
    setTechnicalAuditRecords(prev => {
      const next = prev.map(rec => byId.get(rec.id) || rec);
      try {
        localStorage.setItem(`${STORAGE_KEY}_tech_audits`, JSON.stringify(next));
      } catch {}
      return next;
    });

    if (updatedRecords.length > 0) {
      setFinancialReports(finReports =>
        finReports.map(f => {
          const matched = updatedRecords.find(r => f.code === r.remitoId || f.id === `REP-${r.id}`);
          if (matched) {
            return {
              ...f,
              status: 'Facturado Parcial',
              cargado: matched.operatingCost,
              facturado: matched.billedPrice,
              cobrado: matched.collectedPrice || 0,
              pendingBalance: Math.max(0, matched.billedPrice - (matched.collectedPrice || 0))
            };
          }
          return f;
        })
      );
      const before = new Map<string, TechnicalAuditRecord>(targets.map(r => [r.id, r] as [string, TechnicalAuditRecord]));
      await saveAuditRecordsBatchToFirestore(updatedRecords.map(r => changedFields(before.get(r.id), r)));
    }
    return updatedRecords.length;
  };

  const deleteTechnicalAuditRecord = (id: string) => {
    deleteAuditRecordFromFirestore(id).catch(() => {});
    const target = technicalAuditRecords.find(r => r.id === id);
    setTechnicalAuditRecords(prev => {
      const updated = prev.filter(item => item.id !== id);
      try {
        localStorage.setItem(`${STORAGE_KEY}_tech_audits`, JSON.stringify(updated));
      } catch {}
      return updated;
    });
    if (target) {
      setFinancialReports(prev => prev.filter(f => f.code !== target.remitoId && f.id !== `REP-${target.id}`));
    }
  };

  const addArchivedReceipt = (receiptInput: Omit<ArchivedReceipt, 'id' | 'createdAt'> & { id?: string }): ArchivedReceipt => {
    const newReceipt: ArchivedReceipt = {
      ...receiptInput,
      id: receiptInput.id || uniqueId('ARC'),
      createdAt: new Date().toISOString()
    };
    setArchivedReceipts(prev => [newReceipt, ...prev.filter(r => r.id !== newReceipt.id)]);
    saveArchivedReceiptToFirestore(newReceipt).catch(() => {});
    return newReceipt;
  };

  const deleteArchivedReceipt = (id: string) => {
    deleteArchivedReceiptFromFirestore(id).catch(() => {});
    setArchivedReceipts(prev => prev.filter(r => r.id !== id));
  };

  // Financial actions
  const addFinancialReport = (report: Omit<FinancialMetricRecord, 'id' | 'pendingBalance'>) => {
    const id = uniqueId('REP');
    const pendingBalance = Math.max(0, report.facturado - report.cobrado);
    const newRecord: FinancialMetricRecord = {
      ...report,
      id,
      pendingBalance
    };
    setFinancialReports(prev => [newRecord, ...prev]);
    saveFinancialReportToFirestore(newRecord).catch(() => {});
  };

  const updateFinancialReport = (id: string, updates: Partial<FinancialMetricRecord>) => {
    setFinancialReports(prev =>
      prev.map(item => {
        if (item.id === id) {
          const updated = { ...item, ...updates };
          updated.pendingBalance = Math.max(0, updated.facturado - updated.cobrado);
          saveFinancialReportToFirestore(updated).catch(() => {});
          return updated;
        }
        return item;
      })
    );
  };

  const deleteFinancialReport = (id: string) => {
    deleteFinancialReportFromFirestore(id).catch(() => {});
    setFinancialReports(prev => prev.filter(item => item.id !== id));
  };

  // Projects actions
  const addProject = (project: Omit<ProjectItem, 'id'>) => {
    const id = uniqueId('PRJ');
    const newProject: ProjectItem = { ...project, id };
    setProjects(prev => [{ ...project, id }, ...prev]);
    saveProjectToFirestore(newProject).catch(() => {});
  };

  const updateProject = (id: string, updates: Partial<ProjectItem>) => {
    setProjects(prev => prev.map(p => {
      if (p.id === id) {
        const updated = { ...p, ...updates };
        saveProjectToFirestore(updated).catch(() => {});
        return updated;
      }
      return p;
    }));
  };

  const deleteProject = (id: string) => {
    deleteProjectFromFirestore(id).catch(() => {});
    setProjects(prev => prev.filter(p => p.id !== id));
  };

  // Maintenance actions
  const addMaintenanceService = (service: Omit<MaintenanceServiceItem, 'id'>) => {
    const id = uniqueId('MNT');
    const newService: MaintenanceServiceItem = { ...service, id };
    setMaintenanceServices(prev => [{ ...service, id }, ...prev]);
    saveMaintenanceServiceToFirestore(newService).catch(() => {});
  };

  const updateMaintenanceService = (id: string, updates: Partial<MaintenanceServiceItem>) => {
    setMaintenanceServices(prev => prev.map(s => {
      if (s.id === id) {
        const updated = { ...s, ...updates };
        saveMaintenanceServiceToFirestore(updated).catch(() => {});
        return updated;
      }
      return s;
    }));
  };

  const deleteMaintenanceService = (id: string) => {
    deleteMaintenanceServiceFromFirestore(id).catch(() => {});
    setMaintenanceServices(prev => prev.filter(s => s.id !== id));
  };

  // Material actions
  const updateMaterialStock = (id: string, newStock: number) => {
    setMaterials(prev => {
      const updatedList = prev.map(m => {
        if (m.id === id) {
          const updated = { ...m, stock: Math.max(0, newStock), lastUpdated: todayLocalISO() };
          saveMaterialToFirestore(updated).catch(() => {});
          return updated;
        }
        return m;
      });
      try {
        localStorage.setItem(`${STORAGE_KEY}_materials`, JSON.stringify(updatedList));
      } catch {}
      return updatedList;
    });
  };

  const updateMaterial = (id: string, changes: Partial<Omit<MaterialItem, 'id'>>) => {
    setMaterials(prev => {
      const updatedList = prev.map(m => {
        if (m.id !== id) return m;
        const updated = { ...m, ...changes, id, lastUpdated: todayLocalISO() };
        saveMaterialToFirestore(updated).catch(() => {});
        return updated;
      });
      try {
        localStorage.setItem(`${STORAGE_KEY}_materials`, JSON.stringify(updatedList));
      } catch {}
      return updatedList;
    });
  };

  const addMaterial = (material: Omit<MaterialItem, 'id' | 'lastUpdated'>) => {
    const id = uniqueId('MAT');
    const newMaterial: MaterialItem = {
      ...material,
      id,
      lastUpdated: todayLocalISO()
    };
    setMaterials(prev => {
      const updated = [newMaterial, ...prev];
      try {
        localStorage.setItem(`${STORAGE_KEY}_materials`, JSON.stringify(updated));
      } catch {}
      return updated;
    });
    saveMaterialToFirestore(newMaterial).catch(() => {});
  };

  const bulkAddMaterials = (newMaterials: Partial<MaterialItem>[]): { added: number; updated: number } => {
    const norm = (v?: string) => (v || '').toLowerCase().trim();
    const list = [...materials];
    const changed = new Map<string, MaterialItem>();
    let added = 0;
    let updatedCount = 0;

    newMaterials
      .filter(m => norm(m.name) || norm(m.code))
      .forEach(m => {
        // By code when the file has one, otherwise by name: importing again updates, never duplicates.
        const idx = list.findIndex(x => (norm(m.code) ? norm(x.code) === norm(m.code) : norm(x.name) === norm(m.name)));
        if (idx >= 0) {
          const defined = Object.fromEntries(Object.entries(m).filter(([k, v]) => v !== undefined && k !== 'id'));
          const merged: MaterialItem = { ...list[idx], ...defined, id: list[idx].id, lastUpdated: todayLocalISO() };
          if (!(m.unitPrice && m.unitPrice > 0)) merged.unitPrice = list[idx].unitPrice;
          list[idx] = merged;
          changed.set(merged.id, merged);
          updatedCount++;
          return;
        }
        const id = uniqueId('MAT');
        const item: MaterialItem = {
          id,
          code: m.code?.trim() || id,
          name: m.name?.trim() || 'Material Sin Nombre',
          category: m.category || 'Electricidad',
          stock: m.stock ?? 0,
          unit: m.unit?.trim() || 'Unidades',
          minStock: m.minStock ?? 0,
          unitPrice: m.unitPrice ?? 0,
          location: m.location?.trim() || 'Depósito Central',
          tenantId: m.tenantId || 'tenant_bandiera_hq',
          lastUpdated: todayLocalISO()
        };
        list.unshift(item);
        changed.set(id, item);
        added++;
      });

    setMaterials(list);
    try {
      localStorage.setItem(`${STORAGE_KEY}_materials`, JSON.stringify(list));
    } catch {}
    saveMaterialsBatchToFirestore([...changed.values()]).catch(() => {});
    return { added, updated: updatedCount };
  };

  const deleteMaterial = (id: string) => {
    deleteMaterialFromFirestore(id).catch(() => {});
    setMaterials(prev => {
      const updated = prev.filter(m => m.id !== id);
      try {
        localStorage.setItem(`${STORAGE_KEY}_materials`, JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  // Workers
  const addWorker = (worker: Omit<WorkerItem, 'id'>) => {
    const norm = normalizeWorkerName(worker.name);
    const cleanEmail = (worker.email || '').toLowerCase().trim();

    // Check if worker already exists by normalized name or email in workers
    const existingWorker = workers.find(w =>
      normalizeWorkerName(w.name) === norm ||
      (cleanEmail && (w.email || '').toLowerCase().trim() === cleanEmail)
    );

    // Check if user already exists in users
    const existingUser = users.find(u =>
      normalizeWorkerName(u.displayName) === norm ||
      (cleanEmail && (u.email || '').toLowerCase().trim() === cleanEmail)
    );

    if (existingWorker) {
      // Worker already exists! Update them instead of creating a duplicate!
      const targetId = existingWorker.id;
      unmarkUserAsDeletedLocally(targetId, cleanEmail);
      unmarkUserAsDeletedInFirestore(targetId, cleanEmail).catch(() => {});
      updateWorker(targetId, {
        ...worker,
        phone: worker.phone || existingWorker.phone,
        cuadrilla: worker.cuadrilla || existingWorker.cuadrilla,
        active: worker.active !== undefined ? worker.active : true
      });
      return;
    }

    // Determine ID: If matching user exists, use their uid; otherwise create a canonical WRK ID
    const id = existingUser?.uid || uniqueId('WRK');
    const newWorker: WorkerItem = { ...worker, id };

    unmarkUserAsDeletedLocally(newWorker.id, newWorker.email);
    unmarkUserAsDeletedInFirestore(newWorker.id, newWorker.email).catch(() => {});

    setWorkers(prev => {
      const merged = deduplicateWorkersList([newWorker, ...prev]);
      const updated = sortWorkersAlphabetically(merged);
      try {
        localStorage.setItem(`${STORAGE_KEY}_workers`, JSON.stringify(updated));
      } catch {}
      return updated;
    });

    saveWorkerToFirestore(newWorker).catch(err => {
      console.warn('Could not save new worker to Firestore:', err);
    });

    // Also sync to users database if not already present
    if (!existingUser) {
      createUser({
        uid: newWorker.id,
        displayName: worker.name,
        email: worker.email || `${norm.replace(/\s+/g, '.')}@bandiera.com`,
        role: worker.role,
        category: worker.category,
        isAdministrative: worker.isAdministrative || worker.category === 'Administrativo',
        specialty: worker.specialty || worker.cargo || (worker.category === 'Administrativo' ? 'Administración & Gestión' : worker.role === 'Capataz' ? 'Capataz de Obra' : 'Ayudante de Cuadrilla'),
        cargo: worker.cargo || worker.specialty,
        capatazPercentage: worker.capatazPercentage,
        hourlyRate: worker.hourlyRate,
        salaryMonthly: worker.salaryMonthly,
        cuadrilla: worker.cuadrilla || (worker.category === 'Administrativo' ? 'Sede Central / Administración' : 'Cuadrilla 1 - Valle de Uco'),
        phone: worker.phone,
        active: worker.active !== false
      });
    }
  };

  const updateWorker = (id: string, updates: Partial<WorkerItem>) => {
    let updatedWorkerRef: WorkerItem | null = null;
    setWorkers(prev => {
      const updatedList = prev.map(w => {
        if (w.id === id) {
          const updated: WorkerItem = { ...w, ...updates };
          if (updates.category === 'Administrativo') {
            updated.isAdministrative = true;
          }
          updatedWorkerRef = updated;
          return updated;
        }
        return w;
      });
      const sortedList = sortWorkersAlphabetically(updatedList);
      try {
        localStorage.setItem(`${STORAGE_KEY}_workers`, JSON.stringify(sortedList));
      } catch {}
      return sortedList;
    });

    if (updatedWorkerRef) {
      saveWorkerToFirestore(updatedWorkerRef).catch(err => {
        console.warn('Could not save updated worker to Firestore:', err);
      });
      unmarkUserAsDeletedLocally((updatedWorkerRef as WorkerItem).id, (updatedWorkerRef as WorkerItem).email);
      unmarkUserAsDeletedInFirestore(
        (updatedWorkerRef as WorkerItem).id,
        (updatedWorkerRef as WorkerItem).email
      ).catch(() => {});
    }

    const targetWorker = updatedWorkerRef || workers.find(w => w.id === id);
    if (targetWorker) {
      const matchingUser = users.find(
        u => u.uid === id ||
             (targetWorker.email && u.email && u.email.toLowerCase().trim() === targetWorker.email.toLowerCase().trim()) ||
             u.displayName.toLowerCase().trim() === targetWorker.name.toLowerCase().trim()
      );
      if (matchingUser) {
        const userUpdates: Partial<UserProfile> = {};
        if (updates.name) userUpdates.displayName = updates.name;
        if (updates.role) userUpdates.role = updates.role;
        if (updates.category) userUpdates.category = updates.category;
        if (updates.isAdministrative !== undefined) userUpdates.isAdministrative = updates.isAdministrative;
        if (updates.category === 'Administrativo') userUpdates.isAdministrative = true;
        if (updates.specialty) userUpdates.specialty = updates.specialty;
        if (updates.cargo) userUpdates.cargo = updates.cargo;
        if (updates.capatazPercentage !== undefined) userUpdates.capatazPercentage = updates.capatazPercentage;
        if (updates.hourlyRate !== undefined) userUpdates.hourlyRate = updates.hourlyRate;
        if (updates.salaryMonthly !== undefined) userUpdates.salaryMonthly = updates.salaryMonthly;
        if (updates.phone !== undefined) userUpdates.phone = updates.phone;
        if (updates.email !== undefined) userUpdates.email = updates.email;
        if (updates.active !== undefined) userUpdates.active = updates.active;
        if (updates.cuadrilla !== undefined) userUpdates.cuadrilla = updates.cuadrilla;
        updateUser(matchingUser.uid, userUpdates);
      }
    }
  };

  const deleteWorker = (id: string) => {
    const targetWorker = workers.find(w => w.id === id);
    const targetNormName = normalizeWorkerName(targetWorker?.name);
    const cleanEmail = (targetWorker?.email || '').toLowerCase().trim();

    // 1. Record permanent local tombstone
    recordDeletedUserLocally(id, cleanEmail, targetNormName);

    // 2. Delete from Firestore in background
    deleteWorkerFromFirestore(id, cleanEmail, targetNormName).catch(err => {
      console.warn('Could not delete worker from Firestore:', err);
    });

    // 3. Immediately filter local state and persistent storage
    setWorkers(prev => {
      const updated = prev.filter(w => {
        if (w.id === id) return false;
        if (cleanEmail && (w.email || '').toLowerCase().trim() === cleanEmail) return false;
        if (targetNormName && normalizeWorkerName(w.name) === targetNormName) return false;
        return true;
      });
      try {
        localStorage.setItem(`${STORAGE_KEY}_workers`, JSON.stringify(updated));
      } catch {}
      return updated;
    });

    // 4. Delete matching user in AuthContext if exists
    if (targetWorker) {
      const matchingUser = users.find(
        u => u.uid === id ||
             (cleanEmail && (u.email || '').toLowerCase().trim() === cleanEmail) ||
             (targetNormName && normalizeWorkerName(u.displayName) === targetNormName)
      );
      const isRootAdmin = (matchingUser?.email || '').toLowerCase().trim() === 'admin@admin.com';
      if (matchingUser && !isRootAdmin) {
        deleteUser(matchingUser.uid);
      }
    }
  };

  const bulkAddWorkers = async (
    newWorkersList: Omit<WorkerItem, 'id'>[],
    replaceAll = false
  ): Promise<{ added: number; updated: number; total: number }> => {
    let finalWorkers: WorkerItem[] = [];
    let addedCount = 0;
    let updatedCount = 0;

    if (replaceAll) {
      await clearWorkersCollectionInFirestore();
      finalWorkers = newWorkersList.map((w, idx) => ({
        ...w,
        id: `WRK-${String(idx + 1).padStart(2, '0')}`
      }));
      addedCount = finalWorkers.length;
    } else {
      // Deduplication check: map existing workers by normalized name and clean email
      const existingByName = new Map<string, WorkerItem>();
      const existingByEmail = new Map<string, WorkerItem>();

      workers.forEach(w => {
        const norm = normalizeWorkerName(w.name);
        if (norm) existingByName.set(norm, w);
        const em = (w.email || '').toLowerCase().trim();
        if (em) existingByEmail.set(em, w);
      });

      const updatedMap = new Map<string, WorkerItem>();
      workers.forEach(w => updatedMap.set(w.id, { ...w }));

      newWorkersList.forEach((incomingWorker, idx) => {
        const normName = normalizeWorkerName(incomingWorker.name);
        const incomingEmail = (incomingWorker.email || '').toLowerCase().trim();

        // 1. Check if employee already exists in database
        const existing =
          (normName ? existingByName.get(normName) : undefined) ||
          (incomingEmail ? existingByEmail.get(incomingEmail) : undefined);

        if (existing) {
          // Employee already exists -> Do NOT create a duplicate record!
          // Merge non-empty fields without altering established ID
          const currentInMap = updatedMap.get(existing.id) || existing;
          const merged: WorkerItem = {
            ...currentInMap,
            name: incomingWorker.name || currentInMap.name,
            role: incomingWorker.role || currentInMap.role,
            category: incomingWorker.category || currentInMap.category,
            cargo: incomingWorker.cargo || currentInMap.cargo,
            specialty: incomingWorker.specialty || currentInMap.specialty,
            cuadrilla: incomingWorker.cuadrilla || currentInMap.cuadrilla,
            phone: incomingWorker.phone || currentInMap.phone,
            email: incomingWorker.email || currentInMap.email,
            hourlyRate: incomingWorker.hourlyRate !== undefined ? incomingWorker.hourlyRate : currentInMap.hourlyRate,
            capatazPercentage: incomingWorker.capatazPercentage !== undefined ? incomingWorker.capatazPercentage : currentInMap.capatazPercentage,
            salaryMonthly: incomingWorker.salaryMonthly !== undefined ? incomingWorker.salaryMonthly : currentInMap.salaryMonthly,
            active: incomingWorker.active !== undefined ? incomingWorker.active : currentInMap.active
          };
          updatedMap.set(existing.id, merged);
          updatedCount++;
        } else {
          // Employee does NOT exist -> Add as a new entry
          const newId = uniqueId('WRK');
          const newEntry: WorkerItem = {
            ...incomingWorker,
            id: newId
          };
          updatedMap.set(newId, newEntry);
          if (normName) existingByName.set(normName, newEntry);
          if (incomingEmail) existingByEmail.set(incomingEmail, newEntry);
          addedCount++;
        }
      });

      finalWorkers = Array.from(updatedMap.values());
    }

    finalWorkers = sortWorkersAlphabetically(finalWorkers);
    setWorkers(finalWorkers);
    try {
      localStorage.setItem(`${STORAGE_KEY}_workers`, JSON.stringify(finalWorkers));
    } catch {}

    await saveWorkersBatchToFirestore(finalWorkers);
    finalWorkers.forEach(w => {
      unmarkUserAsDeletedLocally(w.id, w.email);
      unmarkUserAsDeletedInFirestore(w.id, w.email).catch(() => {});
    });
    return { added: addedCount, updated: updatedCount, total: finalWorkers.length };
  };

  // Clientes Actions (Base de Datos de Clientes)
  const addClient = (clientInput: Omit<ClientItem, 'id'> & { id?: string }) => {
    const id = clientInput.id || uniqueId('CLI');
    const newClient: ClientItem = {
      ...clientInput,
      id,
      createdAt: clientInput.createdAt || new Date().toISOString()
    };
    setClients(prev => [newClient, ...prev]);
    saveClientToFirestore(newClient).catch(() => {});
  };

  const bulkAddClients = (newClients: Partial<ClientItem>[]): { added: number; skipped: number } => {
    // One company may have several fincas with the same CUIT: name and finca together identify a client.
    const norm = (v?: string) => (v || '').toLowerCase().trim();
    const keyOf = (c: Partial<ClientItem>) => `${norm(c.razonSocial)}|${norm(c.fincaLocacion)}`;
    const known = new Set(clients.map(keyOf));
    const toAdd: ClientItem[] = [];
    let skipped = 0;

    newClients
      .filter(c => c.razonSocial && c.razonSocial.trim() !== '')
      .forEach(c => {
        if (known.has(keyOf(c))) {
          skipped++;
          return;
        }
        known.add(keyOf(c));
        toAdd.push({
          id: c.id || uniqueId('CLI'),
          razonSocial: c.razonSocial!.trim(),
          cuit: c.cuit?.trim() || '',
          fincaLocacion: c.fincaLocacion?.trim() || '',
          email: c.email?.trim() || '',
          telefono: c.telefono?.trim() || '',
          direccionFiscal: c.direccionFiscal?.trim() || '',
          latitud: c.latitud,
          longitud: c.longitud,
          distanciaKm: Number(c.distanciaKm) || 0,
          notes: c.notes?.trim() || '',
          createdAt: c.createdAt || new Date().toISOString()
        });
      });

    setClients(prev => [...toAdd, ...prev]);
    saveClientsBatchToFirestore(toAdd).catch(() => {});
    return { added: toAdd.length, skipped };
  };

  const updateClient = (id: string, updates: Partial<ClientItem>) => {
    setClients(prev => {
      const updatedList = prev.map(c => {
        if (c.id === id) {
          const updated = { ...c, ...updates };
          saveClientToFirestore(updated).catch(() => {});
          return updated;
        }
        return c;
      });
      return updatedList;
    });
  };

  const deleteClient = (id: string) => {
    deleteClientFromFirestore(id).catch(() => {});
    setClients(prev => prev.filter(c => c.id !== id));
  };

  // -------------------------------------------------------------
  // GESTIÓN DE VEHÍCULOS (AUTONOMÍA POR PATENTE & AMORTIZACIÓN)
  // -------------------------------------------------------------
  const addVehicle = (vehData: Omit<VehicleItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): VehicleItem => {
    const cleanPatente = (vehData.patente || '').trim().toUpperCase();
    const newVehicle: VehicleItem = {
      ...vehData,
      id: vehData.id || uniqueId('VEH'),
      patente: cleanPatente,
      currentMileageKm: Number(vehData.currentMileageKm) || Number(vehData.initialMileageKm) || 0,
      initialMileageKm: Number(vehData.initialMileageKm) || 0,
      purchasePrice: Number(vehData.purchasePrice) || 0,
      residualValue: Number(vehData.residualValue) || 0,
      usefulLifeKm: Number(vehData.usefulLifeKm) || 300000,
      usefulLifeYears: Number(vehData.usefulLifeYears) || 5,
      oilChangeIntervalKm: Number(vehData.oilChangeIntervalKm) || 10000,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    setVehicles(prev => {
      const exists = prev.some(v => v.patente.toUpperCase() === cleanPatente);
      if (exists) {
        return prev.map(v => (v.patente.toUpperCase() === cleanPatente ? { ...v, ...newVehicle } : v));
      }
      return [newVehicle, ...prev];
    });

    saveVehicleToFirestore(newVehicle).catch(() => {});
    return newVehicle;
  };

  const bulkAddVehicles = (newVehicles: Partial<VehicleItem>[]) => {
    const formatted: VehicleItem[] = newVehicles
      .filter(v => v.patente && v.patente.trim() !== '')
      .map((v, i) => {
        const cleanPatente = v.patente!.trim().toUpperCase();
        return {
          id: v.id || `veh_${cleanPatente.replace(/\s+/g, '_').toLowerCase()}_${i + 1}`,
          patente: cleanPatente,
          brand: v.brand?.trim() || 'Genérico',
          model: v.model?.trim() || 'Vehículo de Flota',
          year: Number(v.year) || new Date().getFullYear(),
          type: v.type || 'Camioneta 4x4',
          vin: v.vin?.trim() || '',
          color: v.color?.trim() || '',
          assignedDriver: v.assignedDriver?.trim() || '',
          purchaseDate: v.purchaseDate || todayLocalISO(),
          purchasePrice: Number(v.purchasePrice) || 0,
          residualValue: Number(v.residualValue) || 0,
          usefulLifeKm: Number(v.usefulLifeKm) || 300000,
          usefulLifeYears: Number(v.usefulLifeYears) || 5,
          initialMileageKm: Number(v.initialMileageKm) || 0,
          currentMileageKm: Number(v.currentMileageKm) || Number(v.initialMileageKm) || 0,
          oilChangeIntervalKm: Number(v.oilChangeIntervalKm) || 10000,
          lastOilChangeKm: v.lastOilChangeKm ? Number(v.lastOilChangeKm) : undefined,
          lastOilChangeDate: v.lastOilChangeDate,
          status: v.status || 'Operativo',
          insuranceCompany: v.insuranceCompany?.trim() || '',
          policyNumber: v.policyNumber?.trim() || '',
          vtvExpirationDate: v.vtvExpirationDate,
          fuelType: v.fuelType || 'Diesel 500',
          avgConsumptionL100Km: Number(v.avgConsumptionL100Km) || 10,
          notes: v.notes?.trim() || '',
          createdAt: v.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
      });

    setVehicles(prev => {
      const existingPatentes = new Set(prev.map(v => v.patente.toUpperCase()));
      const toAdd = formatted.filter(v => !existingPatentes.has(v.patente.toUpperCase()));
      toAdd.forEach(v => saveVehicleToFirestore(v).catch(() => {}));
      return [...toAdd, ...prev];
    });
  };

  const updateVehicle = (id: string, updates: Partial<VehicleItem>) => {
    setVehicles(prev => {
      const updatedList = prev.map(v => {
        if (v.id === id) {
          const updated: VehicleItem = {
            ...v,
            ...updates,
            patente: updates.patente ? updates.patente.trim().toUpperCase() : v.patente,
            updatedAt: new Date().toISOString()
          };
          saveVehicleToFirestore(updated).catch(() => {});
          return updated;
        }
        return v;
      });
      return updatedList;
    });
  };

  const deleteVehicle = (id: string) => {
    deleteVehicleFromFirestore(id).catch(() => {});
    setVehicles(prev => prev.filter(v => v.id !== id));
    // Eliminar también eventos asociados de este vehículo
    setVehicleEvents(prev => {
      const toDelete = prev.filter(e => e.vehicleId === id);
      toDelete.forEach(e => deleteVehicleEventFromFirestore(e.id).catch(() => {}));
      return prev.filter(e => e.vehicleId !== id);
    });
  };

  // -------------------------------------------------------------
  // GESTIÓN DE EVENTOS DE VEHÍCULOS (ODÓMETRO, ACEITE, MECÁNICOS)
  // -------------------------------------------------------------
  const addVehicleEvent = (eventData: Omit<VehicleEventItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): VehicleEventItem => {
    const cleanPatente = (eventData.patente || '').trim().toUpperCase();
    const newEvent: VehicleEventItem = {
      ...eventData,
      id: eventData.id || uniqueId('EVT'),
      patente: cleanPatente,
      mileageKm: Number(eventData.mileageKm) || 0,
      cost: Number(eventData.cost) || 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    setVehicleEvents(prev => [newEvent, ...prev]);
    saveVehicleEventToFirestore(newEvent).catch(() => {});

    // Sincronizar automáticamente el odómetro del vehículo y datos de cambio de aceite
    setVehicles(prev =>
      prev.map(veh => {
        if (veh.id === newEvent.vehicleId || veh.patente.toUpperCase() === cleanPatente) {
          const updates: Partial<VehicleItem> = {
            updatedAt: new Date().toISOString()
          };
          if (newEvent.mileageKm > (veh.currentMileageKm || 0)) {
            updates.currentMileageKm = newEvent.mileageKm;
          }
          if (newEvent.type === 'cambio_aceite') {
            updates.lastOilChangeKm = newEvent.mileageKm;
            updates.lastOilChangeDate = newEvent.date;
          }
          const updatedVeh = { ...veh, ...updates };
          saveVehicleToFirestore(updatedVeh).catch(() => {});
          return updatedVeh;
        }
        return veh;
      })
    );

    return newEvent;
  };

  const updateVehicleEvent = (id: string, updates: Partial<VehicleEventItem>) => {
    setVehicleEvents(prev => {
      const updatedList = prev.map(e => {
        if (e.id === id) {
          const updated: VehicleEventItem = {
            ...e,
            ...updates,
            patente: updates.patente ? updates.patente.trim().toUpperCase() : e.patente,
            mileageKm: updates.mileageKm !== undefined ? Number(updates.mileageKm) : e.mileageKm,
            cost: updates.cost !== undefined ? Number(updates.cost) : e.cost,
            updatedAt: new Date().toISOString()
          };
          saveVehicleEventToFirestore(updated).catch(() => {});

          // Si se actualizó kilometraje o cambio de aceite, refrescar vehículo
          if (updated.mileageKm) {
            setVehicles(prevVehs =>
              prevVehs.map(veh => {
                if (veh.id === updated.vehicleId || veh.patente.toUpperCase() === updated.patente.toUpperCase()) {
                  const vUp: Partial<VehicleItem> = {};
                  if (updated.mileageKm > (veh.currentMileageKm || 0)) {
                    vUp.currentMileageKm = updated.mileageKm;
                  }
                  if (updated.type === 'cambio_aceite') {
                    vUp.lastOilChangeKm = updated.mileageKm;
                    vUp.lastOilChangeDate = updated.date;
                  }
                  if (Object.keys(vUp).length > 0) {
                    const u = { ...veh, ...vUp, updatedAt: new Date().toISOString() };
                    saveVehicleToFirestore(u).catch(() => {});
                    return u;
                  }
                }
                return veh;
              })
            );
          }

          return updated;
        }
        return e;
      });
      return updatedList;
    });
  };

  const deleteVehicleEvent = (id: string) => {
    deleteVehicleEventFromFirestore(id).catch(() => {});
    setVehicleEvents(prev => prev.filter(e => e.id !== id));
  };

  const resetAllData = () => {
    try {
      localStorage.removeItem(ZERO_STATE_KEY);
      localStorage.removeItem(`${STORAGE_KEY}_tech_audits`);
      localStorage.removeItem(`${STORAGE_KEY}_clients`);
      localStorage.removeItem(`${STORAGE_KEY}_financials`);
      localStorage.removeItem(`${STORAGE_KEY}_archived_receipts`);
      localStorage.removeItem(`${STORAGE_KEY}_vehicles`);
      localStorage.removeItem(`${STORAGE_KEY}_vehicle_events`);
    } catch {}
    setSystemStatusInFirestore({ isZeroState: false, initialized: true }).catch(() => {});
    setFinancialReports(INITIAL_FINANCIAL_REPORTS);
    setProjects(INITIAL_PROJECTS);
    setMaintenanceServices(INITIAL_MAINTENANCE_SERVICES);
    setMaterials(INITIAL_MATERIALS);
    setWorkers(INITIAL_WORKERS);
    setTechnicalParameters(DEFAULT_TECHNICAL_PARAMETERS);
    setTechnicalAuditRecords(INITIAL_TECHNICAL_AUDIT_RECORDS);
    setClients(INITIAL_CLIENTS);
    setVehicles(INITIAL_VEHICLES);
    setVehicleEvents(INITIAL_VEHICLE_EVENTS);
    setArchivedReceipts([]);
    INITIAL_WORKERS.forEach(w => saveWorkerToFirestore(w).catch(() => {}));
    saveVehiclesBatchToFirestore(INITIAL_VEHICLES).catch(() => {});
    saveVehicleEventsBatchToFirestore(INITIAL_VEHICLE_EVENTS).catch(() => {});
  };

  const clearSystemToZero = (options?: {
    clearAudits?: boolean;
    clearClients?: boolean;
    clearMaterials?: boolean;
    clearFinancials?: boolean;
    clearReceipts?: boolean;
    clearVehicles?: boolean;
  }) => {
    const opts = {
      clearAudits: true,
      clearClients: true,
      clearMaterials: true,
      clearFinancials: true,
      clearReceipts: true,
      clearVehicles: true,
      ...options
    };

    try {
      localStorage.setItem(ZERO_STATE_KEY, 'true');
    } catch {}
    setSystemStatusInFirestore({ isZeroState: true, initialized: true }).catch(() => {});

    if (opts.clearAudits) {
      setTechnicalAuditRecords([]);
      clearAllAuditRecordsInFirestore().catch(() => {});
      try { localStorage.setItem(`${STORAGE_KEY}_tech_audits`, '[]'); } catch {}
    }
    if (opts.clearClients) {
      setClients([]);
      clearAllClientsInFirestore().catch(() => {});
      try { localStorage.setItem(`${STORAGE_KEY}_clients`, '[]'); } catch {}
    }
    if (opts.clearMaterials) {
      setMaterials([]);
      clearAllMaterialsInFirestore().catch(() => {});
      try { localStorage.setItem(`${STORAGE_KEY}_materials`, '[]'); } catch {}
    }
    if (opts.clearFinancials) {
      setFinancialReports([]);
      try { localStorage.setItem(`${STORAGE_KEY}_financials`, '[]'); } catch {}
    }
    if (opts.clearReceipts) {
      setArchivedReceipts([]);
      try { localStorage.setItem(`${STORAGE_KEY}_archived_receipts`, '[]'); } catch {}
    }
    if (opts.clearVehicles) {
      setVehicles([]);
      setVehicleEvents([]);
      clearAllVehiclesInFirestore().catch(() => {});
      clearAllVehicleEventsInFirestore().catch(() => {});
      try {
        localStorage.setItem(`${STORAGE_KEY}_vehicles`, '[]');
        localStorage.setItem(`${STORAGE_KEY}_vehicle_events`, '[]');
      } catch {}
    }
    setProjects([]);
    try { localStorage.setItem(`${STORAGE_KEY}_projects`, '[]'); } catch {}
    setMaintenanceServices([]);
    try { localStorage.setItem(`${STORAGE_KEY}_maintenance`, '[]'); } catch {}
  };

  // Permanently cleans only the initial demo data seeds (e.g. from previous test deployments)
  const clearDemoDataOnly = async () => {
    const demoAuditIds = new Set(INITIAL_TECHNICAL_AUDIT_RECORDS.map(r => r.id));
    const demoClientIds = new Set(INITIAL_CLIENTS.map(c => c.id));
    const demoMaterialIds = new Set(INITIAL_MATERIALS.map(m => m.id));

    for (const id of demoAuditIds) {
      deleteAuditRecordFromFirestore(id).catch(() => {});
    }
    for (const id of demoClientIds) {
      deleteClientFromFirestore(id).catch(() => {});
    }
    for (const id of demoMaterialIds) {
      deleteMaterialFromFirestore(id).catch(() => {});
    }

    setTechnicalAuditRecords(prev => prev.filter(r => !demoAuditIds.has(r.id)));
    setClients(prev => prev.filter(c => !demoClientIds.has(c.id)));
    setMaterials(prev => prev.filter(m => !demoMaterialIds.has(m.id)));
    setFinancialReports([]);
    setArchivedReceipts(prev => prev.filter(r => r.id !== 'ARC-376'));
    setProjects([]);
    setMaintenanceServices([]);

    try {
      localStorage.setItem(ZERO_STATE_KEY, 'true');
      localStorage.setItem(`${STORAGE_KEY}_financials`, '[]');
      localStorage.setItem(`${STORAGE_KEY}_projects`, '[]');
      localStorage.setItem(`${STORAGE_KEY}_maintenance`, '[]');
      localStorage.setItem(`${STORAGE_KEY}_archived_receipts`, '[]');
    } catch {}

    await setSystemStatusInFirestore({ isZeroState: true, initialized: true }).catch(() => {});
  };

  // Aggregated totals dynamically derived from actual audit records (remitos) or explicit financial reports
  const auditCargado = technicalAuditRecords.filter(r => r.status === 'Cargado').reduce((acc, r) => acc + (r.suggestedPrice || 0), 0);
  const auditFacturado = technicalAuditRecords.filter(r => r.status === 'Facturado' || r.status === 'Cobrado').reduce((acc, r) => acc + (r.billedPrice || 0), 0);
  const auditCobrado = technicalAuditRecords.filter(r => r.status === 'Cobrado').reduce((acc, r) => acc + (r.collectedPrice || r.billedPrice || 0), 0);

  const reportCargado = financialReports.reduce((acc, curr) => acc + (curr.cargado || 0), 0);
  const reportFacturado = financialReports.reduce((acc, curr) => acc + (curr.facturado || 0), 0);
  const reportCobrado = financialReports.reduce((acc, curr) => acc + (curr.cobrado || 0), 0);

  const totalCargado = financialReports.length > 0 ? reportCargado : auditCargado;
  const totalFacturado = financialReports.length > 0 ? reportFacturado : auditFacturado;
  const totalCobrado = financialReports.length > 0 ? reportCobrado : auditCobrado;
  const totalPendiente = Math.max(0, totalFacturado - totalCobrado);
  const collectionRate = totalFacturado > 0 ? (totalCobrado / totalFacturado) * 100 : 0;

  // Calculate monthly timeline metrics
  const monthNamesMap: Record<string, { short: string; full: string }> = {
    '01': { short: 'Ene', full: 'Enero' },
    '02': { short: 'Feb', full: 'Febrero' },
    '03': { short: 'Mar', full: 'Marzo' },
    '04': { short: 'Abr', full: 'Abril' },
    '05': { short: 'May', full: 'Mayo' },
    '06': { short: 'Jun', full: 'Junio' },
    '07': { short: 'Jul', full: 'Julio' },
    '08': { short: 'Ago', full: 'Agosto' },
    '09': { short: 'Sep', full: 'Septiembre' },
    '10': { short: 'Oct', full: 'Octubre' },
    '11': { short: 'Nov', full: 'Noviembre' },
    '12': { short: 'Dic', full: 'Diciembre' }
  };

  const monthlyGroups: Record<string, { cargado: number; facturado: number; cobrado: number; count: number }> = {};

  // Standard months for current period
  ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'].forEach(m => {
    monthlyGroups[m] = { cargado: 0, facturado: 0, cobrado: 0, count: 0 };
  });

  if (financialReports.length > 0) {
    financialReports.forEach(r => {
      const p = r.period || '2026-09';
      if (!monthlyGroups[p]) {
        monthlyGroups[p] = { cargado: 0, facturado: 0, cobrado: 0, count: 0 };
      }
      monthlyGroups[p].cargado += r.cargado || 0;
      monthlyGroups[p].facturado += r.facturado || 0;
      monthlyGroups[p].cobrado += r.cobrado || 0;
      monthlyGroups[p].count += 1;
    });
  } else if (technicalAuditRecords.length > 0) {
    technicalAuditRecords.forEach(r => {
      const p = r.date ? r.date.slice(0, 7) : '2026-09';
      if (!monthlyGroups[p]) {
        monthlyGroups[p] = { cargado: 0, facturado: 0, cobrado: 0, count: 0 };
      }
      if (r.status === 'Cargado') {
        monthlyGroups[p].cargado += r.suggestedPrice || 0;
      } else if (r.status === 'Facturado') {
        monthlyGroups[p].facturado += r.billedPrice || 0;
      } else if (r.status === 'Cobrado') {
        monthlyGroups[p].cobrado += r.collectedPrice || r.billedPrice || 0;
        monthlyGroups[p].facturado += r.billedPrice || 0;
      }
      monthlyGroups[p].count += 1;
    });
  }

  const monthlyPerformance: MonthlyPerformanceData[] = Object.keys(monthlyGroups)
    .sort()
    .map(key => {
      const monthNum = key.split('-')[1] || '01';
      const year = key.split('-')[0] || '2026';
      const mInfo = monthNamesMap[monthNum] || { short: monthNum, full: `Mes ${monthNum}` };
      const d = monthlyGroups[key];
      const pendiente = Math.max(0, d.facturado - d.cobrado);
      const efectividadCobro = d.facturado > 0 ? (d.cobrado / d.facturado) * 100 : 0;
      return {
        monthKey: key,
        monthName: `${mInfo.short} ${year.slice(2)}`,
        monthFullName: `${mInfo.full} ${year}`,
        cargado: d.cargado,
        facturado: d.facturado,
        cobrado: d.cobrado,
        pendiente,
        efectividadCobro,
        count: d.count
      };
    });

  return (
    <DataContext.Provider
      value={{
        financialReports,
        projects,
        maintenanceServices,
        materials,
        workers,
        technicalParameters,
        technicalAuditRecords,
        archivedReceipts,
        addArchivedReceipt,
        deleteArchivedReceipt,
        updateTechnicalParameters,
        addTechnicalAuditRecord,
        bulkAddTechnicalAuditRecords,
        bulkUpdateAuditRecordDescriptions,
        bulkPassToFacturado,
        updateTechnicalAuditRecord,
        deleteTechnicalAuditRecord,
        addFinancialReport,
        updateFinancialReport,
        deleteFinancialReport,
        addProject,
        updateProject,
        deleteProject,
        addMaintenanceService,
        updateMaintenanceService,
        deleteMaintenanceService,
        updateMaterialStock,
        updateMaterial,
        addMaterial,
        bulkAddMaterials,
        deleteMaterial,
        addWorker,
        updateWorker,
        deleteWorker,
        bulkAddWorkers,
        clients,
        addClient,
        bulkAddClients,
        updateClient,
        deleteClient,
        vehicles,
        vehicleEvents,
        addVehicle,
        updateVehicle,
        deleteVehicle,
        bulkAddVehicles,
        addVehicleEvent,
        updateVehicleEvent,
        deleteVehicleEvent,
        monthlyPerformance,
        totalCargado,
        totalFacturado,
        totalCobrado,
        totalPendiente,
        collectionRate,
        resetAllData,
        clearSystemToZero,
        clearDemoDataOnly
      }}
    >
      {children}
    </DataContext.Provider>
  );
};

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error('useData must be used within a DataProvider');
  }
  return context;
};
