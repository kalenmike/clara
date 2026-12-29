import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from './select'

export default function SelectDemo() {
  return (
    <Select defaultValue="claude">
      <SelectTrigger className="w-52">
        <SelectValue placeholder="Select a harness" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>Harness</SelectLabel>
          <SelectItem value="claude">Claude Code</SelectItem>
          <SelectItem value="opencode">OpenCode</SelectItem>
          <SelectItem value="pi">Pi</SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
