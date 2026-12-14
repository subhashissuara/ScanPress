import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/**
 * Generates a realistic 2-page digital commercial invoice PDF in-memory
 * so users can immediately test the digital-to-scanned flattening workflow.
 */
export async function generateSampleInvoicePdf(): Promise<{ bytes: Uint8Array; fileName: string }> {
  const pdfDoc = await PDFDocument.create();
  const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  // Page 1: Commercial Invoice (US Letter: 612 x 792 pt)
  const page1 = pdfDoc.addPage([612, 792]);
  const ink = rgb(0.08, 0.1, 0.14);
  const muted = rgb(0.38, 0.42, 0.48);
  const rule = rgb(0.84, 0.86, 0.9);
  const accent = rgb(0.11, 0.28, 0.56);

  // Top Header
  page1.drawText('NORTHBRIDGE INDUSTRIAL SUPPLY', {
    x: 54,
    y: 728,
    size: 15,
    font: helveticaBold,
    color: accent,
  });
  page1.drawText('420 Harbor Parkway, Suite 800  |  Seattle, WA 98101', {
    x: 54,
    y: 711,
    size: 9,
    font: helvetica,
    color: muted,
  });

  page1.drawText('COMMERCIAL INVOICE', {
    x: 398,
    y: 728,
    size: 14,
    font: helveticaBold,
    color: ink,
  });
  page1.drawText('Invoice No: NB-2026-04182', {
    x: 398,
    y: 710,
    size: 9.5,
    font: helvetica,
    color: muted,
  });
  page1.drawText('Issue Date: December 14, 2026', {
    x: 398,
    y: 696,
    size: 9.5,
    font: helvetica,
    color: muted,
  });
  page1.drawText('Payment Terms: Net 30 Days', {
    x: 398,
    y: 682,
    size: 9.5,
    font: helvetica,
    color: muted,
  });

  page1.drawLine({
    start: { x: 54, y: 662 },
    end: { x: 558, y: 662 },
    thickness: 1,
    color: rule,
  });

  // Bill To / Ship To
  page1.drawText('BILL TO', { x: 54, y: 640, size: 8.5, font: helveticaBold, color: muted });
  page1.drawText('Meridian Precision Fabrication LLC', {
    x: 54,
    y: 625,
    size: 10.5,
    font: helveticaBold,
    color: ink,
  });
  page1.drawText('Attn: Accounts Payable Department', {
    x: 54,
    y: 611,
    size: 9.5,
    font: helvetica,
    color: ink,
  });
  page1.drawText('1980 Foundry Road, Building C', {
    x: 54,
    y: 597,
    size: 9.5,
    font: helvetica,
    color: ink,
  });
  page1.drawText('Portland, OR 97209', { x: 54, y: 583, size: 9.5, font: helvetica, color: ink });

  page1.drawText('REFERENCE', { x: 340, y: 640, size: 8.5, font: helveticaBold, color: muted });
  page1.drawText('Purchase Order: PO-88412-MPF', {
    x: 340,
    y: 625,
    size: 9.5,
    font: helvetica,
    color: ink,
  });
  page1.drawText('Account Manager: Elena Rostova', {
    x: 340,
    y: 611,
    size: 9.5,
    font: helvetica,
    color: ink,
  });
  page1.drawText('Delivery Method: Regional Freight', {
    x: 340,
    y: 597,
    size: 9.5,
    font: helvetica,
    color: ink,
  });

  // Table Header
  page1.drawRectangle({
    x: 54,
    y: 530,
    width: 504,
    height: 24,
    color: rgb(0.95, 0.96, 0.98),
  });
  page1.drawText('Description', { x: 64, y: 539, size: 9, font: helveticaBold, color: ink });
  page1.drawText('SKU', { x: 295, y: 539, size: 9, font: helveticaBold, color: ink });
  page1.drawText('Qty', { x: 382, y: 539, size: 9, font: helveticaBold, color: ink });
  page1.drawText('Unit Price', { x: 425, y: 539, size: 9, font: helveticaBold, color: ink });
  page1.drawText('Amount', { x: 502, y: 539, size: 9, font: helveticaBold, color: ink });

  const items = [
    ['CNC Calibrated Bearing Assembly (316L Stainless)', 'NB-BRG-440', '24', '$145.00', '$3,480.00'],
    ['High-Torque Stepper Coupler Kit (12mm Bore)', 'NB-CPL-112', '40', '$38.50', '$1,540.00'],
    ['Precision Optical Limit Sensor Module', 'NB-OPT-209', '16', '$92.00', '$1,472.00'],
    ['Anodized Extrusion Framing Rail (2000mm)', 'NB-EXT-802', '18', '$64.00', '$1,152.00'],
    ['Industrial Calibration & Inspection Certificate', 'SVC-CAL-01', '1', '$320.00', '$320.00'],
  ];

  let y = 508;
  for (const [desc, sku, qty, unit, amount] of items) {
    page1.drawText(desc, { x: 64, y, size: 9.5, font: helvetica, color: ink });
    page1.drawText(sku, { x: 295, y, size: 9, font: helvetica, color: muted });
    page1.drawText(qty, { x: 386, y, size: 9.5, font: helvetica, color: ink });
    page1.drawText(unit, { x: 428, y, size: 9.5, font: helvetica, color: ink });
    page1.drawText(amount, { x: 500, y, size: 9.5, font: helveticaBold, color: ink });

    page1.drawLine({
      start: { x: 54, y: y - 10 },
      end: { x: 558, y: y - 10 },
      thickness: 0.6,
      color: rule,
    });
    y -= 32;
  }

  // Totals block
  const totalsXLabel = 385;
  const totalsXVal = 496;
  page1.drawText('Subtotal', { x: totalsXLabel, y: 318, size: 9.5, font: helvetica, color: muted });
  page1.drawText('$7,964.00', { x: totalsXVal, y: 318, size: 9.5, font: helvetica, color: ink });

  page1.drawText('Freight & Handling', {
    x: totalsXLabel,
    y: 300,
    size: 9.5,
    font: helvetica,
    color: muted,
  });
  page1.drawText('$185.00', { x: totalsXVal, y: 300, size: 9.5, font: helvetica, color: ink });

  page1.drawLine({
    start: { x: 385, y: 288 },
    end: { x: 558, y: 288 },
    thickness: 1,
    color: ink,
  });

  page1.drawText('TOTAL DUE (USD)', {
    x: totalsXLabel,
    y: 268,
    size: 10,
    font: helveticaBold,
    color: ink,
  });
  page1.drawText('$8,149.00', {
    x: 492,
    y: 268,
    size: 12,
    font: helveticaBold,
    color: accent,
  });

  // Remittance Notice
  page1.drawText('REMITTANCE INSTRUCTIONS', {
    x: 54,
    y: 210,
    size: 8.5,
    font: helveticaBold,
    color: muted,
  });
  page1.drawText(
    'Please reference Invoice NB-2026-04182 on all ACH or wire remittances. Questions regarding',
    { x: 54, y: 194, size: 9, font: helvetica, color: muted }
  );
  page1.drawText(
    'shipment inspection or billing adjustments should be submitted within 10 business days.',
    { x: 54, y: 180, size: 9, font: helvetica, color: muted }
  );

  // Signature block
  page1.drawLine({
    start: { x: 54, y: 112 },
    end: { x: 240, y: 112 },
    thickness: 0.8,
    color: ink,
  });
  page1.drawText('Authorized Billing Representative', {
    x: 54,
    y: 98,
    size: 8.5,
    font: helvetica,
    color: muted,
  });

  page1.drawText('Page 1 of 2', { x: 510, y: 42, size: 8.5, font: helvetica, color: muted });

  // Page 2: Terms & Quality Assurance Annex
  const page2 = pdfDoc.addPage([612, 792]);
  page2.drawText('NORTHBRIDGE INDUSTRIAL SUPPLY — TERMS & QUALITY ANNEX', {
    x: 54,
    y: 728,
    size: 11,
    font: helveticaBold,
    color: accent,
  });
  page2.drawLine({
    start: { x: 54, y: 714 },
    end: { x: 558, y: 714 },
    thickness: 1,
    color: rule,
  });

  const clauses = [
    [
      '1. Inspection & Acceptance',
      'All machined assemblies are inspected prior to dispatch under ISO 2768-mK tolerances. Buyer shall inspect delivered packages upon arrival and report any transit discrepancy within ten (10) business days.',
    ],
    [
      '2. Warranty Coverage',
      'Northbridge Industrial Supply warrants that components supplied under Invoice NB-2026-04182 are free from material and workmanship defects for twenty-four (24) months from the date of shipment.',
    ],
    [
      '3. Confidentiality & Document Integrity',
      'Pricing schedules, part tolerances, and custom manufacturing terms contained in this commercial invoice are confidential and intended solely for the named customer account.',
    ],
    [
      '4. Compliance Documentation',
      'Lot traceability records and material test reports (MTR) for 316L stainless assemblies are archived for seven (7) years and remain available upon written audit request.',
    ],
  ];

  let cy = 678;
  for (const [heading, body] of clauses) {
    page2.drawText(heading, { x: 54, y: cy, size: 10.5, font: helveticaBold, color: ink });
    cy -= 18;
    // Simple word wrap at ~86 chars
    const words = body.split(' ');
    let line = '';
    for (const word of words) {
      if ((line + ' ' + word).trim().length > 88) {
        page2.drawText(line.trim(), { x: 54, y: cy, size: 9.5, font: helvetica, color: muted });
        cy -= 15;
        line = word;
      } else {
        line = (line + ' ' + word).trim();
      }
    }
    if (line) {
      page2.drawText(line, { x: 54, y: cy, size: 9.5, font: helvetica, color: muted });
      cy -= 30;
    }
  }

  page2.drawText('Page 2 of 2', { x: 510, y: 42, size: 8.5, font: helvetica, color: muted });

  const bytes = await pdfDoc.save();
  return {
    bytes,
    fileName: 'Northbridge_Invoice_NB-2026-04182.pdf',
  };
}
