import { Document } from '@react-pdf/renderer'
import { InvoicePdf, type InvoicePdfData } from './invoice-pdf'

export function InvoiceBatchPdf({ invoices }: { invoices: InvoicePdfData[] }) {
  return <Document title="Lote de facturas" author={invoices[0]?.company_legal_name}>
    {invoices.map((data, index) => <InvoicePdf key={`${data.invoice_number}-${index}`} data={data} pagesOnly />)}
  </Document>
}
