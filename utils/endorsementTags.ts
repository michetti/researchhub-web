import { EndorsementQualifier } from '@/services/endorsement.service';

export const ENDORSEMENT_QUALIFIER_LABELS: Record<string, string> = {
  collaborated_on_research: 'Collaborated on research',
  colleague_same_institution: 'Colleague at same institution',
  know_personally_outside_work: 'Know personally outside work',
  met_at_conference_or_event: 'Met at conference or event',
  active_in_same_community: 'Active in same community',
};

export const ENDORSEMENT_QUALIFIER_ACTION_PHRASES: Record<string, string> = {
  collaborated_on_research: 'as a research collaborator',
  colleague_same_institution: 'as a colleague from the same institution',
  know_personally_outside_work: 'as someone known personally outside work',
  met_at_conference_or_event: 'as someone met at a conference or event',
  active_in_same_community: 'as someone active in the same community',
};

const toLabelMap = (
  qualifierMap?: Record<string, string> | EndorsementQualifier[]
): Record<string, string> => {
  if (Array.isArray(qualifierMap)) {
    return qualifierMap.reduce<Record<string, string>>((acc, qualifier) => {
      acc[qualifier.code] = qualifier.label;
      return acc;
    }, {});
  }

  return qualifierMap || ENDORSEMENT_QUALIFIER_LABELS;
};

export function formatEndorsementQualifier(
  qualifier?: string,
  qualifierMap?: Record<string, string> | EndorsementQualifier[]
): string {
  if (!qualifier) {
    return '';
  }

  const labelMap = toLabelMap(qualifierMap);
  return labelMap[qualifier] || qualifier;
}

export function formatEndorsementActionText(
  qualifier?: string,
  qualifierMap?: Record<string, string> | EndorsementQualifier[]
): string {
  if (!qualifier) {
    return 'endorsed';
  }

  const phrase = ENDORSEMENT_QUALIFIER_ACTION_PHRASES[qualifier];
  if (phrase) {
    return `endorsed ${phrase}`;
  }

  const label = formatEndorsementQualifier(qualifier, qualifierMap);
  if (!label) {
    return 'endorsed';
  }

  const normalizedLabel = label.charAt(0).toLowerCase() + label.slice(1);
  return `endorsed as ${normalizedLabel}`;
}
