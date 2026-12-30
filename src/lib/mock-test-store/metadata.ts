import { formatMockTestLabel } from '../mock-tests.js';
const EXAM_CATALOGUE_METADATA: Readonly<
  Record<
    string,
    {
      groupId: string;
      groupLabel: string;
      examKey: string;
      examName: string;
      examFullName: string;
      stageLabel: string;
      paperTypeLabel: string;
      latestCycleYear: number;
      verificationStatus: 'pending' | 'verified';
    }
  >
> = {
  'ssc-cgl': {
    groupId: 'ssc',
    groupLabel: 'SSC',
    examKey: 'ssc-cgl',
    examName: 'SSC CGL',
    examFullName:
      'Staff Selection Commission Combined Graduate Level Examination',
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    latestCycleYear: 2025,
    verificationStatus: 'verified',
  },
  'upsc-epfo': {
    groupId: 'upsc',
    groupLabel: 'UPSC',
    examKey: 'upsc-epfo',
    examName: 'UPSC EPFO',
    examFullName:
      'UPSC EPFO Enforcement Officer / Accounts Officer & APFC Recruitment Test',
    stageLabel: 'Recruitment Test',
    paperTypeLabel: 'General Ability Test',
    latestCycleYear: 2025,
    verificationStatus: 'verified',
  },
  'upsc-cse': {
    groupId: 'upsc',
    groupLabel: 'UPSC',
    examKey: 'upsc-cse',
    examName: 'UPSC Civil Services',
    examFullName: 'UPSC Civil Services Examination',
    stageLabel: 'Prelims',
    paperTypeLabel: 'GS Paper I',
    latestCycleYear: 2025,
    verificationStatus: 'pending',
  },
  'upsc-ese-ee': {
    groupId: 'upsc',
    groupLabel: 'UPSC',
    examKey: 'upsc-ese-ee',
    examName: 'UPSC ESE Electrical',
    examFullName:
      'UPSC Engineering Services Examination (Electrical Engineering)',
    stageLabel: 'Prelims',
    paperTypeLabel: 'Electrical Engineering Paper II',
    latestCycleYear: 2026,
    verificationStatus: 'pending',
  },
  'gate-ee': {
    groupId: 'gate',
    groupLabel: 'GATE',
    examKey: 'gate-ee',
    examName: 'GATE Electrical (EE)',
    examFullName:
      'Graduate Aptitude Test in Engineering — Electrical Engineering (EE)',
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    latestCycleYear: 2026,
    verificationStatus: 'pending',
  },
  'rrb-ntpc-graduate': {
    groupId: 'rrb',
    groupLabel: 'RRB',
    examKey: 'rrb-ntpc-graduate',
    examName: 'RRB NTPC Graduate',
    examFullName:
      'Railway Recruitment Board Non-Technical Popular Categories — Graduate Level (CEN 06/2025)',
    stageLabel: 'CBT-1',
    paperTypeLabel: 'CBT-1',
    latestCycleYear: 2025,
    verificationStatus: 'pending',
  },
  'ssc-gd': {
    groupId: 'ssc',
    groupLabel: 'SSC',
    examKey: 'ssc-gd',
    examName: 'SSC GD Constable',
    examFullName:
      'SSC Constable (GD) in CAPFs, NIA, SSF and Rifleman (GD) in Assam Rifles',
    stageLabel: 'CBT',
    paperTypeLabel: 'Paper 1',
    latestCycleYear: 2025,
    verificationStatus: 'verified',
  },
};

const SET_SOURCE_METADATA: Readonly<
  Record<
    string,
    {
      examCycleYear: number;
      stageLabel: string;
      paperTypeLabel: string;
      sittingDate: string | null;
      shift: string | null;
      verificationStatus: 'pending' | 'verified';
    }
  >
> = {
  'ssc-cgl:2024-tier-2-paper-1': {
    examCycleYear: 2024,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2025-01-20',
    shift: null,
    verificationStatus: 'verified',
  },
  'ssc-cgl:2022-tier-2-paper-1-2023-03-02': {
    examCycleYear: 2022,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2023-03-02',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2022-tier-2-paper-1-2023-03-03': {
    examCycleYear: 2022,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2023-03-03',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2022-tier-2-paper-1-2023-03-06': {
    examCycleYear: 2022,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2023-03-06',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2022-tier-2-paper-1-2023-03-07': {
    examCycleYear: 2022,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2023-03-07',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2023-tier-2-paper-1-2023-10-26': {
    examCycleYear: 2023,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2023-10-26',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2024-tier-2-paper-1-2025-01-18': {
    examCycleYear: 2024,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2025-01-18',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2024-tier-2-paper-1-2025-01-20': {
    examCycleYear: 2024,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2025-01-20',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'ssc-cgl:2025-tier-2-paper-1-2026-01-19': {
    examCycleYear: 2025,
    stageLabel: 'Tier II',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2026-01-19',
    shift: '09:00-12:00',
    verificationStatus: 'verified',
  },
  'upsc-epfo:2023-eo-ao': {
    examCycleYear: 2023,
    stageLabel: 'Recruitment Test',
    paperTypeLabel: 'EO / AO',
    sittingDate: '2023-07-02',
    shift: 'Series A',
    verificationStatus: 'verified',
  },
  'upsc-epfo:2023-apfc': {
    examCycleYear: 2023,
    stageLabel: 'Recruitment Test',
    paperTypeLabel: 'APFC',
    sittingDate: '2023-07-02',
    shift: 'Series A',
    verificationStatus: 'verified',
  },
  'upsc-epfo:2025-eo-ao-apfc': {
    examCycleYear: 2025,
    stageLabel: 'Recruitment Test',
    paperTypeLabel: 'Combined EO/AO & APFC',
    sittingDate: '2025-11-30',
    shift: 'Series A',
    verificationStatus: 'pending',
  },
  'upsc-cse:upsc-cse-2025-prelims-gs1': {
    examCycleYear: 2025,
    stageLabel: 'Prelims',
    paperTypeLabel: 'GS Paper I',
    sittingDate: '2025-05-25',
    shift: null,
    verificationStatus: 'pending',
  },
  'upsc-ese-ee:upsc-ese-2026-prelims-ee': {
    examCycleYear: 2026,
    stageLabel: 'Prelims',
    paperTypeLabel: 'Electrical Engineering Paper II',
    sittingDate: '2026-02-08',
    shift: null,
    verificationStatus: 'pending',
  },
  'gate-ee:2026': {
    examCycleYear: 2026,
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    sittingDate: '2026-02-07',
    shift: null,
    verificationStatus: 'pending',
  },
  'gate-ee:2025': {
    examCycleYear: 2025,
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    sittingDate: '2025-02-02',
    shift: null,
    verificationStatus: 'pending',
  },
  'gate-ee:2024': {
    examCycleYear: 2024,
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    sittingDate: '2024-02-11',
    shift: null,
    verificationStatus: 'pending',
  },
  'gate-ee:2023': {
    examCycleYear: 2023,
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    sittingDate: '2023-02-05',
    shift: null,
    verificationStatus: 'pending',
  },
  'gate-ee:2020': {
    examCycleYear: 2020,
    stageLabel: 'GATE EE',
    paperTypeLabel: 'Electrical Engineering',
    sittingDate: '2020-02-08',
    shift: '09:30-12:30',
    verificationStatus: 'verified',
  },
  'rrb-ntpc-graduate:2025-cbt1-16mar-9am': {
    examCycleYear: 2025,
    stageLabel: 'CBT-1',
    paperTypeLabel: 'CBT-1',
    sittingDate: '2026-03-16',
    shift: '09:00-10:30',
    verificationStatus: 'pending',
  },
  'rrb-ntpc-graduate:2024-cbt2-13oct-shift1': {
    examCycleYear: 2024,
    stageLabel: 'CBT-2',
    paperTypeLabel: 'CBT-2',
    sittingDate: '2025-10-13',
    shift: 'Shift 1',
    verificationStatus: 'pending',
  },
  'rrb-ntpc-graduate:rrb-ntpc-grad-cen-06-2025-cbt2-2026-07-10-s1': {
    examCycleYear: 2025,
    stageLabel: 'CBT-2',
    paperTypeLabel: 'CBT-2',
    sittingDate: '2026-07-10',
    shift: '1',
    verificationStatus: 'pending',
  },
  'ssc-gd:2025-cbt-paper-1-2025-02-07-shift-1': {
    examCycleYear: 2025,
    stageLabel: 'CBT',
    paperTypeLabel: 'Paper 1',
    sittingDate: '2025-02-07',
    shift: 'Shift 1',
    verificationStatus: 'verified',
  },
};

export function examMetadata(examKey: string) {
  return (
    EXAM_CATALOGUE_METADATA[examKey] ?? {
      groupId: 'general',
      groupLabel: 'Exams',
      examKey,
      examName: formatMockTestLabel(examKey),
      examFullName: formatMockTestLabel(examKey),
      stageLabel: 'Tier II',
      paperTypeLabel: 'Paper 1',
      latestCycleYear: 2024,
      verificationStatus: 'pending' as const,
    }
  );
}

export function paperMetadata(examKey: string, setSlug: string) {
  const meta = examMetadata(examKey);
  const setMeta = SET_SOURCE_METADATA[`${examKey}:${setSlug}`];
  return {
    examCycleYear: setMeta?.examCycleYear ?? meta.latestCycleYear,
    stageLabel: setMeta?.stageLabel ?? meta.stageLabel,
    paperTypeLabel: setMeta?.paperTypeLabel ?? meta.paperTypeLabel,
    sittingDate: setMeta?.sittingDate ?? null,
    shift: setMeta?.shift ?? null,
    verificationStatus: setMeta?.verificationStatus ?? meta.verificationStatus,
  };
}
