import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  FileText,
  GitBranch,
  Import,
  MessageSquare,
  MessagesSquare,
  Plus,
  Search,
  TriangleAlert,
} from 'lucide-react'
import type { Conversation, Decision, Message, Source, Workspace } from '../core/model'
import { dateTime, Dialog, Empty, plural } from './common'
import type { Edit } from './EditDialog'
import { Excerpt } from './Excerpt'

function Sender({ message }: { message: Message }) {
  return (
    <div className="sender">
      <strong>{message.sender === 'human' ? 'You' : 'Claude'}</strong>
      {message.timestamp && <time dateTime={message.timestamp}>{dateTime(message.timestamp)}</time>}
    </div>
  )
}

function Warnings({ chat }: { chat: Conversation }) {
  return chat.warnings.length > 0 ? (
    <div className="warning">
      <TriangleAlert />
      <div>
        {chat.warnings.map((warning, i) => (
          <p key={i}>{warning}</p>
        ))}
      </div>
    </div>
  ) : null
}

const PAGE_SIZE = 40

function ReadingPane({ chat, edit, focus }: { chat: Conversation; edit: Edit; focus?: Source }) {
  const source = focus?.conversationId === chat.id ? focus.messageId : undefined
  const [page, setPage] = useState(() =>
    Math.max(0, Math.floor(chat.messages.findIndex((m) => m.id === source) / PAGE_SIZE)),
  )
  const list = useRef<HTMLDivElement>(null)
  const positions = useMemo(() => new Map(chat.messages.map((m, i) => [m.id, i + 1])), [chat])

  useEffect(() => {
    const pane = list.current
    const highlighted = pane?.querySelector<HTMLElement>('.highlighted')
    if (highlighted) {
      highlighted.focus({ preventScroll: true })
      highlighted.scrollIntoView({ block: 'nearest' })
    } else if (pane) pane.scrollTop = 0
  }, [page])

  return (
    <section className="reader" aria-label="Reading pane">
      <div className="reader-header">
        <h2>{chat.title}</h2>
        <small>{plural(chat.messages.length, 'message')}</small>
      </div>
      <div className="messages" ref={list}>
        <Warnings chat={chat} />
        {!chat.messages.length && <p className="muted">This conversation has no messages.</p>}
        {chat.messages.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((message, i) => (
          <article
            key={message.id}
            tabIndex={-1}
            className={message.id === source ? 'message highlighted' : 'message'}
          >
            <Sender message={message} />
            {chat.ambiguous && (
              <small className="branch">
                <GitBranch /> Message {page * PAGE_SIZE + i + 1} ·{' '}
                {!message.parentId
                  ? 'Root'
                  : positions.has(message.parentId)
                    ? `Reply to message ${positions.get(message.parentId)}`
                    : 'Parent unavailable'}
              </small>
            )}
            <p className="pre-wrap">{message.text || 'No supported text in this message.'}</p>
            {message.files.map((file, index) => (
              <small className="file-ref" key={index}>
                <FileText />
                {file.name}
              </small>
            ))}
            <button
              className="text-button"
              onClick={() =>
                edit({
                  kind: 'decision',
                  text: message.text,
                  source: { conversationId: chat.id, messageId: message.id },
                })
              }
            >
              <Plus /> Make decision
            </button>
          </article>
        ))}
      </div>
      {chat.messages.length > PAGE_SIZE && (
        <div className="pages">
          <button className="text-button" disabled={!page} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <small>
            Page {page + 1} of {Math.ceil(chat.messages.length / PAGE_SIZE)}
          </small>
          <button
            className="text-button"
            disabled={(page + 1) * PAGE_SIZE >= chat.messages.length}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  )
}

export function Conversations({
  conversations,
  edit,
  focus,
  onImport,
}: {
  conversations: Conversation[]
  edit: Edit
  focus?: Source
  onImport: () => void
}) {
  const [selected, setSelected] = useState(focus?.conversationId)
  const [query, setQuery] = useState('')
  const needle = query.toLocaleLowerCase().trim()
  const matches = useMemo(
    () =>
      conversations
        .filter(
          (c) =>
            !needle ||
            c.title.toLocaleLowerCase().includes(needle) ||
            c.messages.some((m) => m.text.toLocaleLowerCase().includes(needle)),
        )
        .reverse(),
    [conversations, needle],
  )
  const active = matches.find((chat) => chat.id === selected) ?? matches[0]

  if (!conversations.length)
    return (
      <div className="panel">
        <Empty icon={<MessagesSquare />} title="No conversations yet">
          <p>Select the Claude chats you want to keep. Nothing is imported until you choose it.</p>
          <button className="button" onClick={onImport}>
            <Import /> Import conversations
          </button>
        </Empty>
      </div>
    )

  return (
    <div className="conversation-layout">
      <section className="chat-list" aria-label="Conversation list">
        <div className="chat-search">
          <label className="search">
            <Search />
            <input
              aria-label="Search conversations"
              autoComplete="off"
              type="search"
              placeholder="Search conversations"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>
        <div className="chat-results">
          {matches.map((chat) => (
            <button
              key={chat.id}
              aria-pressed={chat.id === active?.id}
              onClick={() => setSelected(chat.id)}
            >
              <span>
                <MessageSquare />
                {chat.title}
              </span>
              <small>
                {plural(chat.messages.length, 'message')}
                {chat.ambiguous && ' · Review branches'}
              </small>
            </button>
          ))}
        </div>
        <button className="button" onClick={onImport}>
          <Import /> Import conversations
        </button>
      </section>
      {active ? (
        <ReadingPane key={active.id} chat={active} edit={edit} focus={focus} />
      ) : (
        <Empty icon={<Search />} title="No matching conversations">
          <button className="text-button" onClick={() => setQuery('')}>
            Clear search
          </button>
        </Empty>
      )}
    </div>
  )
}

export function DecisionSource({
  workspace,
  conversations,
  decision,
  onView,
  onClose,
}: {
  workspace: Workspace
  conversations: Conversation[]
  decision: Decision
  onView: (source: Source) => void
  onClose: () => void
}) {
  const source = decision.source
  const chat = conversations.find((c) => c.id === source?.conversationId)
  const message = chat?.messages.find((m) => m.id === source?.messageId)
  const successor = workspace.decisions.find((d) => d.id === decision.supersededBy)
  const replaces = workspace.decisions.filter((d) => d.supersededBy === decision.id)
  return (
    <Dialog title={successor ? 'Decision history' : 'Decision source'} onClose={onClose} wide>
      <div className="dialog-body stack">
        <section className="stack tight">
          <h3>{successor ? 'Superseded decision' : 'Active decision'}</h3>
          <p className="pre-wrap">{decision.text}</p>
          {successor && (
            <p>
              <strong>Replaced by</strong> · {successor.text}
            </p>
          )}
          {replaces.map((d) => (
            <p key={d.id} className="muted">
              <strong>Replaces</strong> · {d.text}
            </p>
          ))}
        </section>
        {source && message && chat ? (
          <section className="source-quote stack tight">
            <h3>{chat.title}</h3>
            <Sender message={message} />
            <p className="pre-wrap">{message.text || 'This message has no text.'}</p>
            <button className="text-button" onClick={() => onView(source)}>
              Open conversation <ArrowUpRight />
            </button>
          </section>
        ) : (
          <p className="muted">This decision was entered manually.</p>
        )}
      </div>
    </Dialog>
  )
}

export function ConversationExcerpt({
  chat,
  onSelect,
  onClose,
}: {
  chat: Conversation
  onSelect: (excerpt: string) => void
  onClose: () => void
}) {
  const [index, setIndex] = useState(0)
  const message = chat.messages[index]
  return (
    <Dialog title="Review conversation" onClose={onClose} wide>
      <div className="dialog-body stack">
        <h3>{chat.title}</h3>
        <Warnings chat={chat} />
        {message ? (
          <>
            <label className="field">
              Source message
              <select value={index} onChange={(e) => setIndex(Number(e.target.value))}>
                {chat.messages.map((m, i) => (
                  <option value={i} key={m.id}>
                    {i + 1}. {m.sender === 'human' ? 'You' : 'Claude'} · {m.text.slice(0, 64)}
                  </option>
                ))}
              </select>
            </label>
            <Excerpt
              key={message.id}
              label="Message text"
              text={message.text}
              onSelect={onSelect}
            />
          </>
        ) : (
          <p>No messages available.</p>
        )}
      </div>
    </Dialog>
  )
}
