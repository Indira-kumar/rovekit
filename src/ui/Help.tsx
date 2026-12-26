import { Archive, ArrowUpRight, Download, HardDrive } from 'lucide-react'
import { Dialog } from './common'

export function Help({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="How RoveKit works" onClose={onClose}>
      <div className="dialog-body stack help">
        <section>
          <h3>
            <HardDrive /> Work locally
          </h3>
          <p>
            Start from scratch or select chats from an extracted Claude export. Your workspaces stay
            in this browser on this site. Clearing site data removes them.
          </p>
        </section>
        <section>
          <h3>
            <Archive /> Keep a private backup
          </h3>
          <p>
            Download an unencrypted JSON file with your selected history, private notes and
            available originals. Store it somewhere safe. Restore always creates a new copy.
          </p>
        </section>
        <section>
          <h3>
            <ArrowUpRight /> Continue elsewhere
          </h3>
          <p>
            Choose individual items in the portability report. Review the Markdown and paste it into
            a fresh session. No history or integrations transfer automatically.
          </p>
        </section>
        <section>
          <h3>Try Orchard</h3>
          <p>
            Inspect why SQLite replaced PostgreSQL. Review the missing inventory, then use this
            synthetic file to practice reconnecting a document.
          </p>
          <a className="text-button" href="./examples/plots.csv" download>
            <Download /> Download example plots.csv
          </a>
        </section>
      </div>
    </Dialog>
  )
}
