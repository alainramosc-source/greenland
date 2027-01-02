import {
  classifyPosReconTicket,
  createSyntheticPosReconTickets,
  evaluateExternalMatchCapture,
  filterPosReconRows,
  summarizePosReconQueue,
} from './pos-reconciliation.mjs';

describe('pos-reconciliation pure logic (Mostrador external matching)', () => {
  test('classifies all 5 canonical states and marks unsaved drafts as isLocalDraft', () => {
    const seed = createSyntheticPosReconTickets();
    const classified = seed.map((t) => classifyPosReconTicket(t));

    expect(classified.map((r) => r.reconStatus)).toEqual([
      'portal_invoiced',
      'external_invoiced',
      'pending',
      'review',
      'canceled',
    ]);

    // Portal-invoiced & canceled are locked against external capture
    expect(classified[0].editable).toBe(false);
    expect(classified[4].editable).toBe(false);

    // Simulated unpersisted external match is explicitly flagged as local draft
    expect(classified[1].isLocalDraft).toBe(true);
    expect(classified[1].persisted).toBe(false);
  });

  test('evaluates external CFDI evidence: allows optional UUID, sends missing fields or discrepancies to review', () => {
    const ticket = { id: 't1', folio: 'VMP-270101-010', date: '2027-01-01', total: 580.0 };

    // Complete without optional UUID -> external_invoiced
    const okNoUuid = evaluateExternalMatchCapture(ticket, {
      external_folio: 'ext-2501',
      external_uuid: '',
      external_date: '2027-01-02',
      external_amount: '580.00',
    });
    expect(okNoUuid.status).toBe('external_invoiced');
    expect(okNoUuid.reviewReasons).toEqual([]);
    expect(okNoUuid.uuidAvailable).toBe(false);
    expect(okNoUuid.cleaned.external_folio).toBe('EXT-2501');

    // Amount discrepancy -> review
    const diffAmt = evaluateExternalMatchCapture(ticket, {
      external_folio: 'EXT-2502',
      external_uuid: '11111111-2222-3333-4444-555555555555',
      external_date: '2027-01-01',
      external_amount: '550.00',
    });
    expect(diffAmt.status).toBe('review');
    expect(diffAmt.reviewReasons[0]).toMatch(/Diferencia de importe/i);

    // Missing folio + invalid UUID + earlier date -> review with all reasons listed
    const badEvidence = evaluateExternalMatchCapture(ticket, {
      external_folio: '',
      external_uuid: 'NOT-A-UUID',
      external_date: '2026-12-30',
      external_amount: '580',
    });
    expect(badEvidence.status).toBe('review');
    expect(badEvidence.reviewReasons.length).toBe(3);
  });

  test('filters tickets accurately by folio, date range, warehouse, amount range, and status with full summary', () => {
    const rows = createSyntheticPosReconTickets().map((t) => classifyPosReconTicket(t));

    // Filter by warehouse + amount range
    const byWhAndAmt = filterPosReconRows(rows, {
      warehouse: 'Bodega Central B',
      amountMin: '500',
      amountMax: '600',
    });
    expect(byWhAndAmt.map((r) => r.folio)).toEqual(['VMP-270101-002']);

    // Filter by external folio / UUID
    const byExternalFolio = filterPosReconRows(rows, { folio: 'EXT-2410' });
    expect(byExternalFolio.map((r) => r.folio)).toEqual(['VMP-261229-014']);

    // Filter by date range
    const janOnly = filterPosReconRows(rows, { dateFrom: '2027-01-01', dateTo: '2027-01-01' });
    expect(janOnly.map((r) => r.folio)).toEqual(['VMP-270101-001', 'VMP-270101-002']);

    // Full-dataset KPI summary
    const summary = summarizePosReconQueue(rows);
    expect(summary.counts).toMatchObject({
      total: 5,
      portal_invoiced: 1,
      external_invoiced: 1,
      pending: 1,
      review: 1,
      canceled: 1,
      localDraftCount: 1,
    });
    expect(summary.totals.pending).toBe(580);
    expect(summary.totals.external_invoiced).toBe(1450);
  });
});
test('a cent of difference and reservations never pass for an external invoice',()=>{
 const ticket={total:100,billing_status:'reserved'};
 expect(classifyPosReconTicket(ticket).editable).toBe(false);
 const capture={external_amount:'100.01',external_date:'2027-01-01',external_folio:'EXT-1'};
 expect(evaluateExternalMatchCapture(ticket,capture).status).toBe('review');
 const saved=classifyPosReconTicket({...ticket,billing_status:'external_invoiced',external_match:{...capture,external_amount:100,persisted:true,status:'external_invoiced'}});
 expect(saved.editable).toBe(false);
 expect(saved.isLocalDraft).toBe(false);
});
