import { useEffect, useId, useState, type FormEvent } from 'react'
import { ArrowLeft, BookOpen, ExternalLink, Library, LogOut, RefreshCw, ShieldCheck, Star } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'

import { CategoryPill, MediaCover } from '@/features/media/media-ui'
import {
  DEFAULT_GUEST_TRACKS, directOpenUrl, GUEST_ERROR_TEXT, siteOpenUrl, studentNumberInput, withoutSiteParts, trackLabel,
  type GuestLibraryError, type GuestMediaItem, type GuestTrack,
} from '@/features/guest-media/model'
import { cn } from '@/lib/utils'
import { RoleBackdrop } from '@/pages/root/role-choice-page'
import { getGuestTracks, openGuestLibrary } from '@/services/guest-media-service'

/**
 * "/visit" — คลังสื่อแบบเยี่ยมชม (Guest Media Library, 0060). Public: no sign-in, no password, no
 * email. The visitor picks a subject (with its grade), types their student number (leading zeros
 * kept) and sees that subject's published media; a subject with a single medium opens it directly. The number lives only in this page's memory: it
 * is not stored, not put in the URL and not sent to any media site. `?subject=<code>` preselects a
 * subject, so a teacher can share one subject's link. Same light design as the role-choice page.
 */
export function GuestMediaPage() {
  const [params, setParams] = useSearchParams()
  const [tracks, setTracks] = useState<GuestTrack[]>([...DEFAULT_GUEST_TRACKS])
  const [trackCode, setTrackCode] = useState<string | null>(() => params.get('subject'))
  const [number, setNumber] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<GuestLibraryError | 'failed' | null>(null)
  const [library, setLibrary] = useState<{ track: GuestTrack; items: GuestMediaItem[] } | null>(null)
  const numberId = useId()
  const hintId = useId()

  useEffect(() => {
    let active = true
    getGuestTracks().then((t) => { if (active && t.length) setTracks(t) }, () => undefined)
    return () => { active = false }
  }, [])

  // Back from a directly opened site can restore this page as it was left (still "checking")
  useEffect(() => {
    const restored = (e: PageTransitionEvent) => { if (e.persisted) setBusy(false) }
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [])

  const track = tracks.find((t) => t.code === trackCode) ?? null

  const pick = (code: string) => {
    setTrackCode(code)
    setError(null)
    setParams({ subject: code }, { replace: true })
  }

  const open = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!track || busy) return
    setBusy(true)
    setError(null)
    let leaving = false
    try {
      const res = await openGuestLibrary(track.code, number)
      if (!res.ok) setError(res.error)
      else {
        const items = withoutSiteParts(res.items)
        const direct = directOpenUrl(items)
        if (direct) {
          leaving = true
          openHere(direct)
        } else setLibrary({ track, items })
      }
    } catch {
      setError('failed')
    } finally {
      if (!leaving) setBusy(false)
    }
  }

  const leave = () => {
    setLibrary(null)
    setNumber('')
    setError(null)
  }

  return (
    <div className="kc-role-page relative isolate flex min-h-[100dvh] flex-col overflow-x-clip">
      <RoleBackdrop />
      <main
        className={cn(
          'relative z-10 mx-auto w-full max-w-[60rem] flex-1',
          'pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(2.5rem+env(safe-area-inset-bottom))]',
          'pl-[calc(1rem+env(safe-area-inset-left))] pr-[calc(1rem+env(safe-area-inset-right))] sm:pt-10',
        )}
      >
        <Link to="/" className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-3 py-1.5 text-sm font-medium text-slate-600 shadow-sm outline-none hover:text-slate-900 focus-visible:outline-solid focus-visible:outline-[3px] focus-visible:outline-blue-600">
          <ArrowLeft className="size-4" aria-hidden="true" />หน้าแรก
        </Link>

        <header className="mt-5 flex items-center gap-3 sm:mt-7 sm:gap-4">
          <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-100 to-sky-100 text-violet-600 shadow-sm sm:size-14">
            <Library className="size-6 sm:size-7" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">คลังสื่อการเรียนรู้</h1>
            <p className="mt-0.5 text-sm text-slate-500 sm:text-base">เยี่ยมชมได้เลย ไม่ต้องใส่รหัสผ่านหรืออีเมล</p>
          </div>
        </header>

        {library ? (
          <LibraryView library={library} onChangeSubject={() => { setLibrary(null); setError(null) }} onLeave={leave} />
        ) : (
          <form onSubmit={(e) => void open(e)} className="mt-6 space-y-5 sm:mt-8" noValidate>
            <section className="rounded-3xl border border-slate-200/80 bg-white/90 p-4 shadow-sm sm:p-6" aria-labelledby="guest-step-1">
              <h2 id="guest-step-1" className="text-lg font-bold text-slate-900">1. เลือกรายวิชาที่ต้องการดู</h2>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-labelledby="guest-step-1">
                {tracks.map((t) => {
                  const on = t.code === trackCode
                  return (
                    <button
                      key={t.code}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => pick(t.code)}
                      data-testid={`guest-track-${t.code}`}
                      className={cn(
                        'flex items-center gap-3 rounded-2xl border-2 p-3 text-left outline-none transition-colors sm:p-4',
                        'focus-visible:outline-solid focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-violet-600',
                        on ? 'border-violet-400 bg-violet-50' : 'border-slate-200 bg-white hover:border-violet-200 hover:bg-violet-50/40',
                      )}
                    >
                      <span aria-hidden="true" className={cn('flex size-10 shrink-0 items-center justify-center rounded-full', on ? 'bg-violet-500 text-white' : 'bg-sky-50 text-sky-600')}>
                        <BookOpen className="size-5" />
                      </span>
                      <span className="min-w-0 flex-1 text-base font-semibold text-slate-800">{t.subjectName}</span>
                      <span className={cn('shrink-0 rounded-full px-2.5 py-1 text-sm font-bold', on ? 'bg-violet-500 text-white' : 'bg-amber-100 text-amber-800')}>{t.gradeLabel}</span>
                    </button>
                  )
                })}
              </div>
            </section>

            <section className={cn('rounded-3xl border border-slate-200/80 bg-white/90 p-4 shadow-sm transition-opacity sm:p-6', !track && 'opacity-60')} aria-labelledby="guest-step-2">
              <h2 id="guest-step-2" className="text-lg font-bold text-slate-900">2. ใส่เลขประจำตัวนักเรียน</h2>
              <label htmlFor={numberId} className="mt-3 block text-sm font-medium text-slate-700">
                เลขประจำตัวนักเรียน <span className="font-normal text-slate-500">(ใส่เลข 0 ข้างหน้าด้วย เช่น 01234)</span>
              </label>
              <input
                id={numberId}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                maxLength={15}
                value={number}
                disabled={!track}
                onChange={(e) => { setNumber(studentNumberInput(e.target.value)); setError(null) }}
                aria-describedby={hintId}
                aria-invalid={error === 'not_found' || error === 'bad_number' ? true : undefined}
                placeholder={track ? 'เช่น 01234' : 'เลือกรายวิชาก่อน'}
                data-testid="guest-number"
                className="mt-1.5 block h-14 w-full rounded-2xl border-2 border-slate-200 bg-white px-4 text-center text-2xl font-semibold tracking-[0.2em] text-slate-900 outline-none placeholder:text-base placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:border-violet-400 disabled:cursor-not-allowed disabled:bg-slate-50"
              />
              <p id={hintId} className="mt-2 flex gap-1.5 text-xs leading-relaxed text-slate-500">
                <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                ใช้เลขประจำตัวที่มีในระบบของโรงเรียน ระบบใช้เพื่อเปิดคลังสื่อเท่านั้น ไม่แสดงชื่อหรือคะแนนของใคร
              </p>

              {error && (
                <p role="alert" className="mt-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700" data-testid="guest-error">
                  {error === 'failed' ? 'เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' : GUEST_ERROR_TEXT[error]}
                </p>
              )}

              <button
                type="submit"
                disabled={!track || !number || busy}
                data-testid="guest-open"
                className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-violet-500 text-base font-bold text-white shadow-sm outline-none transition-colors hover:bg-violet-600 focus-visible:outline-solid focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-violet-600 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {busy ? <RefreshCw className="size-5 animate-spin" aria-hidden="true" /> : <Library className="size-5" aria-hidden="true" />}
                {busy ? 'กำลังตรวจเลขประจำตัว…' : track ? `เข้าดูคลังสื่อ ${trackLabel(track)}` : 'เข้าดูคลังสื่อ'}
              </button>
            </section>
          </form>
        )}
      </main>
    </div>
  )
}

/** same tab (a new one would be blocked after the check), and without a referrer like the card's link */
function openHere(url: string) {
  const a = document.createElement('a')
  a.href = url
  a.referrerPolicy = 'no-referrer'
  a.click()
}

function LibraryView({ library, onChangeSubject, onLeave }: { library: { track: GuestTrack; items: GuestMediaItem[] }; onChangeSubject: () => void; onLeave: () => void }) {
  const { track, items } = library
  return (
    <section className="mt-6 sm:mt-8" aria-labelledby="guest-library-title" data-testid="guest-library">
      <div className="flex flex-wrap items-center gap-2 rounded-3xl border border-slate-200/80 bg-white/90 p-4 shadow-sm sm:p-5">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-slate-500">สื่อการเรียนรู้รายวิชา</p>
          <h2 id="guest-library-title" className="text-xl font-bold text-slate-900 sm:text-2xl">
            {track.subjectName} <span className="ml-1 rounded-full bg-amber-100 px-2.5 py-0.5 align-middle text-base text-amber-800">{track.gradeLabel}</span>
          </h2>
        </div>
        <button type="button" onClick={onChangeSubject} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">
          <RefreshCw className="size-4" aria-hidden="true" />เปลี่ยนรายวิชา
        </button>
        <button type="button" onClick={onLeave} className="inline-flex h-10 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50" data-testid="guest-leave">
          <LogOut className="size-4" aria-hidden="true" />ออก
        </button>
      </div>

      {items.length === 0 ? (
        <p className="mt-5 rounded-3xl border border-dashed border-slate-300 bg-white/80 p-8 text-center text-sm text-slate-500" data-testid="guest-empty">
          ครูยังไม่ได้เพิ่มสื่อในรายวิชานี้ แวะมาดูใหม่เร็ว ๆ นี้นะ
        </p>
      ) : (
        <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <li key={item.id}>
              <article className="flex h-full flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-sm" data-testid="guest-media-card">
                <MediaCover item={item} url={null} />
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <CategoryPill category={item.category} />
                    {item.featured && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                        <Star className="size-3.5" aria-hidden="true" />แนะนำ
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-semibold leading-snug text-slate-900 [overflow-wrap:anywhere]">{item.title}</h3>
                  {item.description && <p className="line-clamp-3 text-sm leading-relaxed text-slate-500">{item.description}</p>}
                  {item.howToUse && <p className="line-clamp-2 text-xs leading-relaxed text-slate-500">วิธีใช้: {item.howToUse}</p>}
                  {item.publisherName && <p className="mt-auto truncate pt-1 text-xs text-slate-400">เผยแพร่โดย {item.publisherName}</p>}
                  <a
                    href={siteOpenUrl(item.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                    className="mt-1 flex h-11 items-center justify-center gap-2 rounded-2xl bg-sky-500 text-sm font-bold text-white outline-none hover:bg-sky-600 focus-visible:outline-solid focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                  >
                    <ExternalLink className="size-4" aria-hidden="true" />เปิดสื่อ
                  </a>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
