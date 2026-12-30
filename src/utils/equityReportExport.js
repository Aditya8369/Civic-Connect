import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { toCsv, downloadCsv, formatDateStamp } from './csv'

function safeNumber(value, fallback = 'N/A') {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function exportEquityReportCsv(analyzedWards = [], timeWindowLabel = 'Last 90 Days') {
  const wards = Array.isArray(analyzedWards)
    ? analyzedWards.filter((w) => w && typeof w === 'object')
    : []
  if (wards.length === 0) return false

  const headers = [
    'Ward ID',
    'Ward Name',
    'Period',
    'Total Complaints',
    'Resolved',
    'Pending',
    'Overdue',
    'Resolution Rate (%)',
    'SLA Compliance (%)',
    'Avg Resolution (hrs)',
    'Equity Score (0-100)',
    'Status',
    'Explanation',
  ]

  const rows = wards.map((w) => [
    w.wardId || '',
    w.wardName || '',
    timeWindowLabel,
    safeNumber(w.totalComplaints, 0),
    safeNumber(w.resolvedComplaints, 0),
    safeNumber(w.pendingComplaints, 0),
    safeNumber(w.overdueComplaints, 0),
    safeNumber(w.resolutionRate, 'N/A'),
    safeNumber(w.slaCompliance, 'N/A'),
    safeNumber(w.avgResolutionHours, 'N/A'),
    safeNumber(w.scorecard?.score, 'Insufficient Data'),
    w.underserved?.status || 'insufficient_data',
    w.underserved?.explanation || '',
  ])

  const csv = toCsv([headers, ...rows])
  downloadCsv(`civic-equity-report-${formatDateStamp()}.csv`, csv)
  return true
}

export function exportEquityReportPdf(analyzedWards = [], timeWindowLabel = 'Last 90 Days') {
  const wards = Array.isArray(analyzedWards)
    ? analyzedWards.filter((w) => w && typeof w === 'object')
    : []
  if (wards.length === 0) return false

  const doc = new jsPDF({ orientation: 'landscape' })
  doc.setFontSize(16)
  doc.text('Civic-Connect: Ward-Level Service Equity Report', 14, 16)
  doc.setFontSize(9)
  doc.setTextColor(100)
  doc.text(`Analysis Period: ${timeWindowLabel} | Generated: ${new Date().toLocaleString()}`, 14, 22)

  autoTable(doc, {
    startY: 28,
    head: [['Ward', 'Total', 'Resolved %', 'SLA %', 'Backlog %', 'Avg Hrs', 'Score', 'Assessment']],
    body: wards.map((w) => {
      const resRate = safeNumber(w.resolutionRate, null)
      const sla = safeNumber(w.slaCompliance, null)
      const backlog = safeNumber(w.backlogRate, null)
      const avgHrs = safeNumber(w.avgResolutionHours, null)
      return [
        `${w.wardId || ''} - ${w.wardName || ''}`,
        safeNumber(w.totalComplaints, 0),
        resRate !== null ? `${resRate}%` : 'N/A',
        sla !== null ? `${sla}%` : 'N/A',
        backlog !== null ? `${backlog}%` : 'N/A',
        avgHrs !== null ? `${avgHrs}h` : 'N/A',
        safeNumber(w.scorecard?.score, 'N/A'),
        w.underserved?.isFlagged
          ? 'Attention Needed'
          : w.dataSufficient
            ? 'Adequate'
            : 'Insufficient Data',
      ]
    }),
    styles: { fontSize: 8, cellPadding: 2.5 },
    headStyles: { fillColor: [30, 58, 138] },
  })

  doc.save(`civic-equity-report-${formatDateStamp()}.pdf`)
  return true
}
