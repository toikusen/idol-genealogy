import { getDiffFields, getDeleteSummary, getEffectiveProposed, getRelatedSubjectName, isReportProposal, buildSongReportPayload } from './proposal-diff.utils';
import { Proposal } from '../models';

const baseProposal: Proposal = {
  id: '1', table_name: 'members', record_id: 'm1', operation: 'UPDATE',
  proposed_data: { name: 'New Name' }, original_data: { name: 'Old Name' },
  reviewed_data: null, status: 'approved', submitter_id: null,
  submitter_name: 'Alice', submitter_email: null,
  reviewer_note: null, submitter_note: null, created_at: '', reviewed_at: null, reviewed_by: null,
};

describe('getEffectiveProposed', () => {
  it('returns reviewed_data when present', () => {
    const p = { ...baseProposal, reviewed_data: { name: 'Reviewed' } };
    expect(getEffectiveProposed(p)).toEqual({ name: 'Reviewed' });
  });

  it('falls back to proposed_data when reviewed_data is null', () => {
    expect(getEffectiveProposed(baseProposal)).toEqual({ name: 'New Name' });
  });
});

describe('isReportProposal', () => {
  it('is true for an UPDATE with no proposed fields', () => {
    expect(isReportProposal({ ...baseProposal, proposed_data: {} })).toBe(true);
  });

  it('is false for an UPDATE that changes a field', () => {
    expect(isReportProposal(baseProposal)).toBe(false);
  });

  it('is false for INSERT and DELETE, whose empty payloads are meaningful', () => {
    expect(isReportProposal({ ...baseProposal, operation: 'INSERT', proposed_data: {} })).toBe(false);
    expect(isReportProposal({ ...baseProposal, operation: 'DELETE', proposed_data: {} })).toBe(false);
  });
});

describe('buildSongReportPayload', () => {
  const song = { youtube_url: 'https://youtu.be/old' };

  it('stays a bare report when no link is suggested', () => {
    const payload = buildSongReportPayload(song, '   ');
    expect(payload).toEqual({ proposed_data: {}, original_data: null });
    expect(isReportProposal({ operation: 'UPDATE', proposed_data: payload.proposed_data })).toBe(true);
  });

  it('stays a bare report when the suggested link matches the current one', () => {
    expect(buildSongReportPayload(song, 'https://youtu.be/old')).toEqual({ proposed_data: {}, original_data: null });
  });

  it('becomes a real one-field diff when a new link is suggested', () => {
    const payload = buildSongReportPayload(song, '  https://youtu.be/new  ');
    expect(payload).toEqual({
      proposed_data: { youtube_url: 'https://youtu.be/new' },
      original_data: { youtube_url: 'https://youtu.be/old' },
    });
    expect(isReportProposal({ operation: 'UPDATE', proposed_data: payload.proposed_data })).toBe(false);
  });

  it('handles a song that has no link yet', () => {
    expect(buildSongReportPayload({ youtube_url: null }, 'https://youtu.be/new')).toEqual({
      proposed_data: { youtube_url: 'https://youtu.be/new' },
      original_data: { youtube_url: null },
    });
  });
});

describe('getDeleteSummary', () => {
  it('never shows raw ids for a history delete', () => {
    const p: Proposal = {
      ...baseProposal, table_name: 'history', operation: 'DELETE',
      original_data: { member_id: 'b4e69f99-03ba-4deb-b873-96b8fb6ab0dd', group_id: 'g1' },
    };
    expect(getDeleteSummary(p)).toBe('刪除了一筆歷程紀錄');
  });

  it('uses name_at_time for a history delete when present', () => {
    const p: Proposal = {
      ...baseProposal, table_name: 'history', operation: 'DELETE',
      original_data: { member_id: 'm1', name_at_time: 'みるく' },
    };
    expect(getDeleteSummary(p)).toBe('刪除了「みるく」的歷程紀錄');
  });

  it('uses song title for a song delete', () => {
    const p: Proposal = {
      ...baseProposal, table_name: 'member_songs', operation: 'DELETE',
      original_data: { member_id: 'm1', title: 'Sunrise' },
    };
    expect(getDeleteSummary(p)).toBe('刪除了歌曲「Sunrise」');
  });

  it('uses name for other tables', () => {
    const p: Proposal = { ...baseProposal, operation: 'DELETE' };
    expect(getDeleteSummary(p)).toBe('刪除了「Old Name」');
  });
});

describe('getRelatedSubjectName', () => {
  const historyProposal: Proposal = {
    ...baseProposal, table_name: 'history',
    proposed_data: { name_at_time: '朝陽愛央' },
    original_data: { member_id: 'm1', group_id: 'g1' },
  };
  const memberNames: Record<string, string> = { m1: '朝陽愛央(現名)' };
  const groupNames: Record<string, string> = { g1: '月宵◇クレシェンテ' };

  it('resolves the member of a history row', () => {
    expect(getRelatedSubjectName(historyProposal, 'member_id', id => memberNames[id])).toBe('朝陽愛央(現名)');
  });

  it('falls back to name_at_time when the member id is unresolvable', () => {
    expect(getRelatedSubjectName(historyProposal, 'member_id', () => undefined)).toBe('朝陽愛央');
  });

  it('resolves the group of a history row without name_at_time fallback', () => {
    expect(getRelatedSubjectName(historyProposal, 'group_id', id => groupNames[id])).toBe('月宵◇クレシェンテ');
    expect(getRelatedSubjectName(historyProposal, 'group_id', () => undefined)).toBeNull();
  });

  it('uses the song title for song proposals', () => {
    const p: Proposal = {
      ...baseProposal, table_name: 'group_songs',
      proposed_data: { title: 'ルミナス' }, original_data: null,
    };
    expect(getRelatedSubjectName(p, 'member_id', () => undefined)).toBe('ルミナス');
  });

  it('returns null for main-record proposals', () => {
    expect(getRelatedSubjectName(baseProposal, 'member_id', id => memberNames[id])).toBeNull();
  });
});

describe('getDiffFields - UPDATE', () => {
  it('returns diff fields in PROPOSAL_ALLOWED_FIELDS order', () => {
    const fields = getDiffFields(baseProposal);
    expect(fields.length).toBe(1);
    expect(fields[0].key).toBe('name');
    expect(fields[0].oldValue).toBe('Old Name');
    expect(fields[0].newValue).toBe('New Name');
    expect(fields[0].label).toBe('姓名');
  });

  it('shows "—" for empty original value', () => {
    const p = { ...baseProposal, original_data: { name: '' }, proposed_data: { name: 'Alice' } };
    const fields = getDiffFields(p);
    expect(fields[0].oldValue).toBe('—');
  });

  it('uses reviewed_data over proposed_data', () => {
    const p = { ...baseProposal, reviewed_data: { name: 'Admin Edit' } };
    const fields = getDiffFields(p);
    expect(fields[0].newValue).toBe('Admin Edit');
  });
});

describe('getDiffFields - INSERT', () => {
  it('returns proposed fields with oldValue "—"', () => {
    const p: Proposal = {
      ...baseProposal, operation: 'INSERT',
      original_data: null, proposed_data: { name: 'Brand New' },
    };
    const fields = getDiffFields(p);
    expect(fields[0].oldValue).toBe('—');
    expect(fields[0].newValue).toBe('Brand New');
  });

  it('omits empty fields from INSERT diff', () => {
    const p: Proposal = {
      ...baseProposal, operation: 'INSERT',
      original_data: null, proposed_data: { name: 'Alice', nickname: '' },
    };
    const fields = getDiffFields(p);
    expect(fields.every(f => f.key !== 'nickname')).toBeTrue();
  });
});

describe('getDiffFields for a member-page history edit', () => {
  it('shows only the corrected fields, ignoring joined relations in original_data', () => {
    // The member page snapshots the whole timeline row (with its joined group)
    // and the panel submits every non-empty allowed field.
    const original = {
      id: 'h1', member_id: 'm1', group_id: 'g1', status: 'active',
      joined_at: '2024-01-01', left_at: null, name_at_time: null,
      group: { id: 'g1', name: 'G' },
    };
    const p: Proposal = {
      ...baseProposal, table_name: 'history', record_id: 'h1', operation: 'UPDATE',
      original_data: original,
      proposed_data: { member_id: 'm1', group_id: 'g1', status: 'graduated', joined_at: '2024-01-01', left_at: '2025-03-31' },
    };
    expect(getDiffFields(p).map(f => [f.key, f.oldValue, f.newValue])).toEqual([
      ['status', 'active', 'graduated'],
      ['left_at', '—', '2025-03-31'],
    ]);
  });
});

describe('getDiffFields for a cleared history field', () => {
  it('shows the old date being removed when left_at is proposed as null', () => {
    const p: Proposal = {
      ...baseProposal, table_name: 'history', record_id: 'h1', operation: 'UPDATE',
      original_data: { member_id: 'm1', status: 'active', joined_at: '2024-01-01', left_at: '2025-03-31' },
      proposed_data: { member_id: 'm1', status: 'active', joined_at: '2024-01-01', left_at: null },
    };
    expect(getDiffFields(p)).toEqual([
      { key: 'left_at', label: jasmine.any(String) as any, oldValue: '2025-03-31', newValue: '—' },
    ]);
  });
});
