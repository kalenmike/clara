import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
} from './table'

export default function TableDemo() {
  return (
    <TableContainer>
      <Table>
        <TableCaption>Connected harness adapters</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Adapter</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Version</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>OpenCode</TableCell>
            <TableCell>Connected</TableCell>
            <TableCell>2.1.1</TableCell>
          </TableRow>
          <TableRow>
            <TableCell>Claude Code</TableCell>
            <TableCell>Idle</TableCell>
            <TableCell>2.1.325</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </TableContainer>
  )
}
