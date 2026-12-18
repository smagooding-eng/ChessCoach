import { BoardSetupCard } from '@/components/BoardSetupCard';
import { useState } from 'react';
import { SocialLinks } from '@/components/SocialLinks';
import { Link } from 'wouter';
import { ArrowLeft, Check, Save, Trash2, RotateCcw, Star, Volume2 } from 'lucide-react';
import { playSound, SOUND_GROUPS } from '@/lib/sounds';
import { BOARD_GROUPS, boardGroupOf } from '@/lib/boardGroups';
import { useDashboardRedesignFlag } from '@/hooks/use-app-config';
import { RedesignHeader } from '@/components/RedesignHeader';
import { LanguageSettings } from '@/components/LanguagePicker';
import { RD, REDESIGN_ON } from '@/lib/redesignTheme';
import { PIECE_THEME_TYPES, themeTypeOf } from '@/lib/pieceThemes';
import {
  useSettings, hapticsSupported, BOARD_THEMES, BOARD_TEXTURES, isPhotoBoard, SOUND_PACKS, type SoundPack, PIECE_STYLES, PIECE_SHAPES, BOARD_SIZES, APP_BACKGROUNDS, BG_PHOTOS, CARD_GLASS, type CardGlass,
  type BoardTheme, type BoardTexture, type PieceStyle, type PieceShape, type BoardSize, type AppBackground, type SavedTheme,
} from '@/context/SettingsContext';

const CHESSCOM_GREEN = REDESIGN_ON ? RD.green : '#81b64c';
const TEXT_LIGHT = REDESIGN_ON ? RD.text : '#e8e6e3';
const TEXT_MUTED = REDESIGN_ON ? RD.muted : '#9e9b98';
const BG_CARD = REDESIGN_ON ? RD.cardSolid : '#302e2b';
const SELECTED_BG = 'rgba(255,255,255,0.08)';

function SwatchButton({ active, onClick, children, label }: { active: boolean; onClick: () => void; children: React.ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      className="flex flex-col items-center gap-2 p-3 rounded-xl transition-all"
      style={{
        background: active ? SELECTED_BG : 'rgba(255,255,255,0.05)',
        border: active ? `1.5px solid ${CHESSCOM_GREEN}` : '1px solid rgba(255,255,255,0.1)',
      }}
    >
      {children}
      <span className="text-[11px] font-bold flex items-center gap-1 text-center leading-tight" style={{ color: active ? TEXT_LIGHT : TEXT_MUTED }}>
        {active && <Check className="w-3 h-3 shrink-0" style={{ color: CHESSCOM_GREEN }} />} {label}
      </span>
    </button>
  );
}

function ToggleRow({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      onClick={() => onChange(!checked)}
      className="w-full flex items-center justify-between gap-4 p-4 rounded-xl text-left"
      style={{ background: BG_CARD, border: '1px solid rgba(255,255,255,0.06)' }}
    >
      <div>
        <p className="text-sm font-bold" style={{ color: TEXT_LIGHT }}>{label}</p>
        <p className="text-xs mt-0.5" style={{ color: TEXT_MUTED }}>{description}</p>
      </div>
      <div className="shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors" style={{ background: checked ? CHESSCOM_GREEN : 'rgba(255,255,255,0.15)' }}>
        <div className="w-5 h-5 rounded-full bg-white transition-transform" style={{ transform: checked ? 'translateX(20px)' : 'translateX(0)' }} />
      </div>
    </button>
  );
}

function ColorPickerRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 p-3 rounded-xl cursor-pointer" style={{ background: BG_CARD, border: '1px solid rgba(255,255,255,0.06)' }}>
      <span className="text-sm font-bold" style={{ color: TEXT_LIGHT }}>{label}</span>
      <div className="flex items-center gap-2">
        <span className="text-xs font-mono" style={{ color: TEXT_MUTED }}>{value}</span>
        <div className="relative w-9 h-9 rounded-lg overflow-hidden" style={{ border: '1px solid rgba(255,255,255,0.15)' }}>
          <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="absolute -inset-1 w-12 h-12 cursor-pointer" style={{ background: value }} />
        </div>
      </div>
    </label>
  );
}

// Plays a short sample of a sound pack: a move, a capture, then a check.
function previewSoundPack(pack: SoundPack) {
  const gap = SOUND_PACKS[pack]?.group === 'natural' ? 560 : 380;
  playSound('move', pack);
  setTimeout(() => playSound('capture', pack), gap);
  setTimeout(() => playSound('check', pack), gap * 2.1);
}

export default function SettingsPage() {
  const {
    boardTheme, setBoardTheme,
    boardTexture, setBoardTexture,
    pieceStyle, setPieceStyle,
    pieceShape, setPieceShape,
    appBackground, setAppBackground,
    uiStyle, setUiStyle, bgPhoto, setBgPhoto, cardGlass, setCardGlass,
    boardCustomColors, setBoardCustomColor,
    pieceCustomColors, setPieceCustomColor,
    confirmMoves, setConfirmMoves,
    showCoordinates, setShowCoordinates,
    showLegalMoves, setShowLegalMoves,
    soundEnabled, setSoundEnabled, hapticsEnabled, setHapticsEnabled, soundPack, setSoundPack,
    promotionChoice, setPromotionChoice,
    boardSize, setBoardSize,
    savedThemes, saveCurrentAsTheme, applyTheme, deleteTheme,
    setAsMyDefault, hasCustomDefault, revertToDefault,
  } = useSettings();

  const [themeNameInput, setThemeNameInput] = useState('');
  const [savedFlash, setSavedFlash] = useState(false);
  const [defaultFlash, setDefaultFlash] = useState(false);

  const handleSaveTheme = () => {
    saveCurrentAsTheme(themeNameInput || 'My Theme');
    setThemeNameInput('');
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1500);
  };

  const handleSetDefault = () => {
    setAsMyDefault();
    setDefaultFlash(true);
    setTimeout(() => setDefaultFlash(false), 1500);
  };

  const { enabled: redesign } = useDashboardRedesignFlag();
  // Enhanced UI groups the page into tabs; classic shows everything in one list as before.
  const [stab, setStab] = useState<'setup' | 'pieces' | 'boards' | 'themes' | 'play'>('setup');
  const vis = (k: typeof stab) => (!redesign || stab === k ? '' : 'hidden');
  // In the enhanced UI the board groups are separate choices: picking a classic
  // colour switches off a photographic board (otherwise the photo would keep
  // covering it and the tap would look like it did nothing). Classic UI unchanged.
  const pickClassicBoard = (key: BoardTheme) => {
    setBoardTheme(key);
    if (redesign && isPhotoBoard(boardTexture)) setBoardTexture('flat');
  };
  const [themeType, setThemeType] = useState<string>(() => themeTypeOf(pieceShape));
  const [boardGroup, setBoardGroup] = useState<string>(() => boardGroupOf(boardTexture));
  const activeBoardGroup = BOARD_GROUPS.find((g) => g.id === boardGroup) ?? BOARD_GROUPS[0];
  const activeType = PIECE_THEME_TYPES.find((t) => t.id === themeType) ?? PIECE_THEME_TYPES[0];

  // One piece-set swatch, shared by the Theme section: the knight of each side, so sets can be told apart
  const pieceSwatch = (key: PieceShape) => {
    const info = PIECE_SHAPES[key];
    if (key === 'default') return <span className="text-3xl leading-none">♞</span>;
    if (info.raster) {
      return (
        <span className="flex items-end">
          <img src={`/pieces/${key}/wN.webp?v=${info.version ?? 1}`} alt="" className="w-9 h-9 object-contain" />
          <img src={`/pieces/${key}/bN.webp?v=${info.version ?? 1}`} alt={info.label} className="w-9 h-9 object-contain" />
        </span>
      );
    }
    return <img src={`/pieces/${key}/wN.svg`} alt={info.label} className="w-9 h-9" />;
  };

  return (
    <div className={`cs-settings max-w-2xl mx-auto ${redesign ? 'lg:max-w-[1100px] space-y-3 px-3 pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:px-0 md:pb-6' : 'space-y-6 p-4 md:p-0'}`}>
      {redesign && (
        <>
          <RedesignHeader
            title="Settings"
            backHref="/"
            right={
              <button onClick={revertToDefault} aria-label={hasCustomDefault ? 'Revert to my default' : 'Revert to default'} className="flex items-center gap-1.5 rounded-full px-3 py-2 text-[12px] font-bold" style={{ background: 'rgba(255,255,255,.06)', border: `1px solid ${RD.border}`, color: RD.text }}>
                <RotateCcw size={14} /> Revert
              </button>
            }
          />
          <p className="-mt-1 px-1 pb-1 text-[13px]" style={{ color: RD.muted }}>Customize how ChessScout.net looks and plays</p>
          <div className="sticky top-0 lg:top-[60px] z-20 -mx-1 px-1 pb-1 pt-1" style={{ background: RD.bg }}>
            <div className="grid grid-cols-5 gap-1 rounded-[16px] p-1 lg:max-w-[760px]" style={{ background: RD.cardSolid, border: `1px solid ${RD.border}` }}>
              {([['setup', 'Set-up'], ['boards', 'Boards'], ['pieces', 'Pieces'], ['themes', 'Themes'], ['play', 'Play & Sound']] as const).map(([id, label]) => {
                const on = stab === id;
                return (
                  <button key={id} onClick={() => setStab(id)} aria-pressed={on} className="rounded-[12px] py-2.5 text-[11.5px] font-bold transition-colors sm:text-[12.5px]"
                    style={on ? { background: 'rgba(255,255,255,.08)', color: RD.text, boxShadow: `inset 0 0 0 1.5px ${RD.green}` } : { background: 'transparent', color: RD.muted }}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
      {!redesign && (
      <>
      <div className="flex items-center justify-between">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm" style={{ color: TEXT_MUTED }}>
          <ArrowLeft className="w-4 h-4" /> Back
        </Link>
        <button
          onClick={revertToDefault}
          className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg"
          style={{ background: 'rgba(255,255,255,0.05)', color: TEXT_MUTED, border: '1px solid rgba(255,255,255,0.1)' }}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {hasCustomDefault ? 'Revert to My Default' : 'Revert to Default'}
        </button>
      </div>

      <div>
        <h1 className="text-2xl font-black" style={{ color: TEXT_LIGHT }}>Settings</h1>
        <p className="text-sm mt-1" style={{ color: TEXT_MUTED }}>Customize how ChessScout.net looks and plays</p>
      </div>
      </>
      )}

      {redesign && (
        <section className={vis('setup')}>
          <BoardSetupCard mode="settings" />
        </section>
      )}
      {(!redesign || stab !== 'setup') && <LanguageSettings text={TEXT_LIGHT} muted={TEXT_MUTED} card={BG_CARD} border="rgba(255,255,255,0.1)" />}

      {redesign && (
        <section className={vis('pieces')}>
          <h2 className="text-sm font-black uppercase tracking-wide mb-1" style={{ color: TEXT_MUTED }}>Piece Sets</h2>
          <p className="text-xs mb-4" style={{ color: TEXT_MUTED }}>Choose your pieces by type, then style.</p>

          {PIECE_THEME_TYPES.length > 1 && (
          <div className="grid gap-1 rounded-[14px] p-1 mb-2" style={{ gridTemplateColumns: `repeat(${Math.min(3, PIECE_THEME_TYPES.length)}, minmax(0, 1fr))`, background: RD.cardSolid, border: `1px solid ${RD.border}` }}>
            {PIECE_THEME_TYPES.map((t) => {
              const on = t.id === activeType.id;
              return (
                <button key={t.id} onClick={() => setThemeType(t.id)} aria-pressed={on} className="rounded-[10px] py-2 text-[13px] font-bold transition-colors"
                  style={on ? { background: 'rgba(255,255,255,.08)', color: RD.text, boxShadow: `inset 0 0 0 1.5px ${RD.green}` } : { background: 'transparent', color: RD.muted }}>
                  {t.label} <span className="text-[11px] opacity-70">{t.shapes.length}</span>
                </button>
              );
            })}
          </div>
          )}
          <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>{activeType.blurb}</p>
          <div className="grid grid-cols-2 gap-2 mb-2">
            {activeType.shapes.map((key) => (
              <SwatchButton key={key} active={pieceShape === key} onClick={() => setPieceShape(key)} label={PIECE_SHAPES[key].label}>
                {pieceSwatch(key)}
              </SwatchButton>
            ))}
          </div>
          {PIECE_SHAPES[pieceShape]?.attribution && pieceShape !== 'default' && (
            <p className="text-[10px] mb-1" style={{ color: TEXT_MUTED }}>{PIECE_SHAPES[pieceShape].attribution}</p>
          )}

        </section>
      )}

      {redesign && (
        <section className={vis('boards')}>
          <h2 className="text-sm font-black uppercase tracking-wide mb-1" style={{ color: TEXT_MUTED }}>Boards</h2>
          <p className="text-xs mb-4" style={{ color: TEXT_MUTED }}>Choose a material, then a board.</p>
          <div className="-mx-1 mb-2 overflow-x-auto px-1">
            <div className="flex min-w-max gap-1 rounded-[14px] p-1" style={{ background: RD.cardSolid, border: `1px solid ${RD.border}` }}>
              {BOARD_GROUPS.map((g) => {
                const on = g.id === activeBoardGroup.id;
                const count = g.id === 'classic' ? Object.keys(BOARD_THEMES).length + 1 : g.boards.filter((k) => BOARD_TEXTURES[k]).length;
                return (
                  <button key={g.id} onClick={() => setBoardGroup(g.id)} aria-pressed={on} className="whitespace-nowrap rounded-[10px] px-3 py-2 text-[13px] font-bold transition-colors"
                    style={on ? { background: 'rgba(255,255,255,.08)', color: RD.text, boxShadow: `inset 0 0 0 1.5px ${RD.green}` } : { background: 'transparent', color: RD.muted }}>
                    {g.label} <span className="text-[11px] opacity-70">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>{activeBoardGroup.blurb}</p>
          {activeBoardGroup.id !== 'classic' && (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              {activeBoardGroup.boards.filter((k) => BOARD_TEXTURES[k]).map((key) => {
                const t = BOARD_TEXTURES[key];
                const img = t.thumb ?? t.boardImage;
                return (
                  <SwatchButton key={key} active={boardTexture === key} onClick={() => setBoardTexture(key)} label={t.label}>
                    <div className="w-full aspect-square rounded-lg" style={{ backgroundImage: img ? `url('${img}')` : t.backgroundImage, backgroundSize: '100% 100%', border: '1px solid rgba(255,255,255,0.1)' }} />
                  </SwatchButton>
                );
              })}
            </div>
          )}
        </section>
      )}

      <section className={vis('boards') + (redesign && activeBoardGroup.id !== 'classic' ? ' hidden' : '')}>
        <h2 className="text-sm font-black uppercase tracking-wide mb-1" style={{ color: TEXT_MUTED }}>{redesign ? 'Classic Boards' : 'Board Color'}</h2>
        {redesign && <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>Plain two-tone boards, or pick your own colors with Custom.</p>}
        {!redesign && <div className="mb-2" />}
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 mb-3">
          {(Object.keys(BOARD_THEMES) as Exclude<BoardTheme, 'custom'>[]).map((key) => {
            const t = BOARD_THEMES[key];
            return (
              <SwatchButton key={key} active={boardTheme === key} onClick={() => pickClassicBoard(key)} label={t.label}>
                <div className="w-full aspect-square rounded-lg overflow-hidden grid grid-cols-2 grid-rows-2" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
                  <div style={{ background: t.light }} /><div style={{ background: t.dark }} />
                  <div style={{ background: t.dark }} /><div style={{ background: t.light }} />
                </div>
              </SwatchButton>
            );
          })}
          <SwatchButton active={boardTheme === 'custom'} onClick={() => pickClassicBoard('custom')} label="Custom">
            <div className="w-full aspect-square rounded-lg overflow-hidden grid grid-cols-2 grid-rows-2" style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
              <div style={{ background: boardCustomColors.light }} /><div style={{ background: boardCustomColors.dark }} />
              <div style={{ background: boardCustomColors.dark }} /><div style={{ background: boardCustomColors.light }} />
            </div>
          </SwatchButton>
        </div>
        {boardTheme === 'custom' && (
          <div className="space-y-2 mb-3">
            <ColorPickerRow label="Light Squares" value={boardCustomColors.light} onChange={(c) => setBoardCustomColor('light', c)} />
            <ColorPickerRow label="Dark Squares" value={boardCustomColors.dark} onChange={(c) => setBoardCustomColor('dark', c)} />
          </div>
        )}
      </section>

      <section className={vis('boards') + (redesign && activeBoardGroup.id !== 'classic' ? ' hidden' : '')}>
        <h2 className="text-sm font-black uppercase tracking-wide mb-1" style={{ color: TEXT_MUTED }}>{redesign ? 'Classic Board Texture' : 'Board Texture'}</h2>
        <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>A subtle surface pattern on top of your board color</p>
        <div className={`grid grid-cols-4 gap-2 ${redesign ? 'lg:grid-cols-8' : ''}`}>
          {(Object.keys(BOARD_TEXTURES) as BoardTexture[]).filter((key) => !isPhotoBoard(key)).map((key) => {
            const t = BOARD_TEXTURES[key];
            return (
              <SwatchButton key={key} active={boardTexture === key} onClick={() => setBoardTexture(key)} label={t.label}>
                <div className="w-full aspect-square rounded-lg" style={{ background: '#769656', backgroundImage: t.backgroundImage, backgroundSize: t.backgroundSize, border: '1px solid rgba(255,255,255,0.1)' }} />
              </SwatchButton>
            );
          })}
        </div>
      </section>

      {!redesign && (
      <>
      <section>
        <h2 className="text-sm font-black uppercase tracking-wide mb-1" style={{ color: TEXT_MUTED }}>Premium Boards</h2>
        <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>Photographic marble, stone and wood. These replace your board color.</p>
        <div className={`grid grid-cols-4 gap-2 ${redesign ? 'lg:grid-cols-8' : ''}`}>
          {(Object.keys(BOARD_TEXTURES) as BoardTexture[]).filter((key) => key.startsWith('cs-')).map((key) => {
            const t = BOARD_TEXTURES[key];
            return (
              <SwatchButton key={key} active={boardTexture === key} onClick={() => setBoardTexture(key)} label={t.label}>
                {/* The whole board, exactly as it will look behind the pieces */}
                <div className="w-full aspect-square rounded-lg" style={{ backgroundImage: t.boardImage ? `url('${t.boardImage}')` : t.backgroundImage, backgroundSize: '100% 100%', border: '1px solid rgba(255,255,255,0.1)' }} />
              </SwatchButton>
            );
          })}
        </div>
      </section>

      <section>
        <h2 className="text-sm font-black uppercase tracking-wide mb-1" style={{ color: TEXT_MUTED }}>Piece Shape</h2>
        <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>Real alternate artwork, not just a recolor</p>
        <div className="grid grid-cols-2 gap-2 mb-2">
          {(Object.keys(PIECE_SHAPES) as PieceShape[]).filter((key) => !PIECE_SHAPES[key].hidden && !PIECE_SHAPES[key].raster).map((key) => (
            <SwatchButton key={key} active={pieceShape === key} onClick={() => setPieceShape(key)} label={PIECE_SHAPES[key].label}>
              {key === 'default' ? (
                <span className="text-3xl leading-none">♞</span>
              ) : (
                // Every shape here is real static SVG artwork at
                // /pieces/<key>/wN.svg -- showing the actual knight for
                // each, instead of the same generic glyph for all of
                // them, is the whole point: it's the only way to
                // actually tell these shapes apart before picking one.
                PIECE_SHAPES[key].raster ? (
                  // Raster sets (e.g. Marble) show both sides: the white/black contrast is the point
                  <span className="flex items-end">
                    <img src={`/pieces/${key}/wN.webp?v=4`} alt="" className="w-9 h-9 object-contain" />
                    <img src={`/pieces/${key}/bN.webp?v=4`} alt={PIECE_SHAPES[key].label} className="w-9 h-9 object-contain" />
                  </span>
                ) : (
                  <img src={`/pieces/${key}/wN.svg`} alt={PIECE_SHAPES[key].label} className="w-9 h-9" />
                )
              )}
            </SwatchButton>
          ))}
        </div>
        {pieceShape !== 'default' && PIECE_SHAPES[pieceShape].attribution && (
          <p className="text-[10px]" style={{ color: TEXT_MUTED }}>{PIECE_SHAPES[pieceShape].attribution}</p>
        )}
      </section>
      </>
      )}

      {/* Recolouring only applies to the classic sets, so it lives under that tab */}
      <section className={vis('pieces') + (redesign && activeType.id !== 'classic' ? ' hidden' : '')}>
        <h2 className="text-sm font-black uppercase tracking-wide mb-1" style={{ color: TEXT_MUTED }}>Piece Style</h2>
        <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>
          Color and finish for the pieces themselves{pieceShape !== 'default' ? ' — not used with a non-default shape' : ''}
        </p>
        <div className="grid grid-cols-4 gap-2 mb-3">
          {(Object.keys(PIECE_STYLES) as Exclude<PieceStyle, 'custom'>[]).map((key) => {
            const t = PIECE_STYLES[key];
            return (
              <SwatchButton key={key} active={pieceStyle === key} onClick={() => setPieceStyle(key)} label={t.label}>
                <div className="flex items-center gap-0.5">
                  <span className="text-2xl leading-none" style={t.previewLight
                    ? { background: t.previewLight, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', WebkitTextStroke: '1px #555' }
                    : { color: t.light, WebkitTextStroke: '1px #555', ...t.finish }}>♞</span>
                  <span className="text-2xl leading-none" style={t.previewDark
                    ? { background: t.previewDark, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent', WebkitTextStroke: '1px #999' }
                    : { color: t.dark, WebkitTextStroke: '1px #999', ...t.finish }}>♞</span>
                </div>
              </SwatchButton>
            );
          })}
          <SwatchButton active={pieceStyle === 'custom'} onClick={() => setPieceStyle('custom')} label="Custom">
            <div className="flex items-center gap-0.5">
              <span className="text-2xl leading-none" style={{ color: pieceCustomColors.light, WebkitTextStroke: '1px #555' }}>♞</span>
              <span className="text-2xl leading-none" style={{ color: pieceCustomColors.dark, WebkitTextStroke: '1px #999' }}>♞</span>
            </div>
          </SwatchButton>
        </div>
        {pieceStyle === 'custom' && (
          <div className="space-y-2">
            <ColorPickerRow label="White Pieces" value={pieceCustomColors.light} onChange={(c) => setPieceCustomColor('light', c)} />
            <ColorPickerRow label="Black Pieces" value={pieceCustomColors.dark} onChange={(c) => setPieceCustomColor('dark', c)} />
          </div>
        )}
      </section>

      <section className={vis('themes')}>
        <h2 className="text-sm font-black uppercase tracking-wide mb-1" style={{ color: TEXT_MUTED }}>App Look</h2>
        <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>Solid cards, or a photo, colour or chess board behind every page with see-through cards</p>
        <div className="grid grid-cols-2 gap-2 md:max-w-[520px]">
          {([
            { id: 'standard' as const, label: 'Standard' },
            { id: 'photo' as const, label: 'Photo backdrop' },
          ]).map((o) => {
            const sample = BG_PHOTOS.find((p) => p.id === bgPhoto) ?? BG_PHOTOS[0];
            return (
              <SwatchButton key={o.id} active={uiStyle === o.id} onClick={() => setUiStyle(o.id)} label={o.label}>
                <div className="relative w-full overflow-hidden rounded-lg" style={{ aspectRatio: '16 / 10', background: '#050A0B', border: '1px solid rgba(255,255,255,0.1)' }}>
                  {o.id === 'photo' && (
                    <>
                      {sample.css
                        ? <div className="absolute inset-0" style={{ background: sample.css, backgroundSize: '25% 40%' }} />
                        : <img src={sample.thumb ?? sample.src} alt="" className="cs-keep-img absolute inset-0 h-full w-full object-cover" style={{ filter: 'blur(1.5px)' }} />}
                      <div className="absolute inset-0" style={{ background: 'rgba(5,10,11,.45)' }} />
                    </>
                  )}
                  <div className="absolute left-[10%] right-[10%] top-[14%] h-[30%] rounded-md" style={{ background: o.id === 'photo' ? 'rgba(13,21,22,.6)' : '#0D1516', border: '1px solid rgba(255,255,255,.08)' }} />
                  <div className="absolute left-[10%] right-[40%] top-[52%] h-[30%] rounded-md" style={{ background: o.id === 'photo' ? 'rgba(13,21,22,.6)' : '#0D1516', border: '1px solid rgba(255,255,255,.08)' }} />
                  <div className="absolute left-[64%] right-[10%] top-[52%] h-[30%] rounded-md" style={{ background: o.id === 'photo' ? 'rgba(129,182,76,.55)' : '#81B64C' }} />
                </div>
              </SwatchButton>
            );
          })}
        </div>
        {uiStyle === 'photo' && (
          <div className="mt-4 space-y-4">
            {([['photo', 'Photo'], ['colour', 'Colour'], ['board', 'Chess board']] as const).map(([group, title]) => (
            <div key={group}>
              <p className="text-xs font-bold mb-2" style={{ color: TEXT_LIGHT }}>{title}</p>
              <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
                {BG_PHOTOS.filter((p) => p.group === group).map((p) => {
                  const on = bgPhoto === p.id;
                  return (
                    <button key={p.id} onClick={() => setBgPhoto(p.id)} aria-label={p.label}
                      className="group relative overflow-hidden rounded-xl text-left"
                      style={{ aspectRatio: '4 / 3', border: on ? `2px solid ${CHESSCOM_GREEN}` : '1px solid rgba(255,255,255,0.1)' }}>
                      {p.css
                        ? <span className="absolute inset-0" style={{ background: p.css, backgroundSize: '25% 33.4%' }} />
                        : <img src={p.thumb ?? p.src} alt="" loading="lazy" className="cs-keep-img absolute inset-0 h-full w-full object-cover transition-transform group-hover:scale-105" />}
                      <span className="absolute inset-x-0 bottom-0 flex items-center gap-1 px-2 pb-1.5 pt-4 text-[11px] font-bold text-white"
                        style={{ background: 'linear-gradient(transparent, rgba(0,0,0,.75))' }}>
                        {on && <Check className="w-3 h-3 shrink-0" style={{ color: CHESSCOM_GREEN }} />} <span className="truncate">{p.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            ))}
            <div>
              <p className="text-xs font-bold mb-2" style={{ color: TEXT_LIGHT }}>Card transparency</p>
              <div className="grid grid-cols-3 gap-2 md:max-w-[520px]">
                {(Object.keys(CARD_GLASS) as CardGlass[]).map((k) => (
                  <button key={k} onClick={() => setCardGlass(k)}
                    className="rounded-xl px-3 py-2.5 text-left"
                    style={{ background: cardGlass === k ? SELECTED_BG : 'rgba(255,255,255,0.05)', border: cardGlass === k ? `1.5px solid ${CHESSCOM_GREEN}` : '1px solid rgba(255,255,255,0.1)' }}>
                    <span className="block text-[13px] font-bold" style={{ color: TEXT_LIGHT }}>{CARD_GLASS[k].label}</span>
                    <span className="block text-[11px]" style={{ color: TEXT_MUTED }}>{CARD_GLASS[k].sub}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      <section className={vis('themes') + (uiStyle === 'photo' ? ' opacity-50' : '')}>
        <h2 className="text-sm font-black uppercase tracking-wide mb-1" style={{ color: TEXT_MUTED }}>App Background</h2>
        <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>{uiStyle === 'photo' ? 'Only used with the Standard look' : 'A subtle tint behind the whole app, not just the board'}</p>
        <div className={`grid grid-cols-4 gap-2 ${redesign ? 'lg:grid-cols-8' : ''}`}>
          {(Object.keys(APP_BACKGROUNDS) as AppBackground[]).map((key) => {
            const t = APP_BACKGROUNDS[key];
            return (
              <SwatchButton key={key} active={appBackground === key} onClick={() => setAppBackground(key)} label={t.label}>
                <div className="w-full aspect-square rounded-lg" style={{ background: '#141413', ...t.css, border: '1px solid rgba(255,255,255,0.1)' }} />
              </SwatchButton>
            );
          })}
        </div>
      </section>

      <section className={vis('themes')}>
        <h2 className="text-sm font-black uppercase tracking-wide mb-3" style={{ color: TEXT_MUTED }}>My Themes</h2>
        <div className="flex gap-2 mb-3">
          <input
            type="text"
            value={themeNameInput}
            onChange={(e) => setThemeNameInput(e.target.value)}
            placeholder="Theme name (e.g. Sunset Blitz)"
            className="flex-1 px-3 py-2.5 rounded-xl text-sm"
            style={{ background: BG_CARD, border: '1px solid rgba(255,255,255,0.1)', color: TEXT_LIGHT }}
          />
          <button
            onClick={handleSaveTheme}
            className="px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-1.5 shrink-0"
            style={{ background: savedFlash ? 'rgba(255,255,255,0.08)' : CHESSCOM_GREEN, color: savedFlash ? TEXT_LIGHT : '#000' }}
          >
            {savedFlash ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            {savedFlash ? 'Saved' : 'Save Current'}
          </button>
        </div>
        {savedThemes.length > 0 && (
          <div className="space-y-2">
            {savedThemes.map((t: SavedTheme) => (
              <div key={t.id} className="flex items-center justify-between gap-3 p-3 rounded-xl" style={{ background: BG_CARD, border: '1px solid rgba(255,255,255,0.06)' }}>
                <button onClick={() => applyTheme(t)} className="flex items-center gap-3 flex-1 text-left">
                  <div className="flex rounded overflow-hidden" style={{ border: '1px solid rgba(255,255,255,0.15)' }}>
                    <div className="w-5 h-5" style={{ background: t.boardColors.light }} />
                    <div className="w-5 h-5" style={{ background: t.boardColors.dark }} />
                  </div>
                  <span className="text-sm font-bold" style={{ color: TEXT_LIGHT }}>{t.name}</span>
                </button>
                <button onClick={() => deleteTheme(t.id)} className="p-1.5 rounded-lg" style={{ color: TEXT_MUTED }}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={vis('boards')}>
        <h2 className="text-sm font-black uppercase tracking-wide mb-3" style={{ color: TEXT_MUTED }}>Board Size</h2>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(BOARD_SIZES) as BoardSize[]).map((key) => {
            const t = BOARD_SIZES[key];
            return (
              <SwatchButton key={key} active={boardSize === key} onClick={() => setBoardSize(key)} label={t.label}>
                <div className="w-full flex items-center justify-center h-8">
                  <div className="rounded" style={{ width: `${20 + (t.maxWidth / 720) * 24}px`, height: `${20 + (t.maxWidth / 720) * 24}px`, background: 'rgba(255,255,255,0.14)', border: '1px solid rgba(255,255,255,0.22)' }} />
                </div>
              </SwatchButton>
            );
          })}
        </div>
      </section>

      <section className={`space-y-2 ${vis('play')}`}>
        <h2 className="text-sm font-black uppercase tracking-wide mb-1" style={{ color: TEXT_MUTED }}>Gameplay</h2>
        <ToggleRow label="Confirm Moves" description="Tap a big confirm button before your move is played — like pressing a chess clock" checked={confirmMoves} onChange={setConfirmMoves} />
        <ToggleRow label="Board Coordinates" description="Show file/rank labels (a-h, 1-8) around the board edge" checked={showCoordinates} onChange={setShowCoordinates} />
        <ToggleRow label="Legal Move Dots" description="Highlight where a selected piece can move — turn off if you'd rather not see them" checked={showLegalMoves} onChange={setShowLegalMoves} />
        <ToggleRow label="Ask on Promotion" description="Choose which piece to promote to, instead of always auto-queening" checked={promotionChoice === 'ask'} onChange={(v) => setPromotionChoice(v ? 'ask' : 'queen')} />
        <ToggleRow label="Move Sounds" description="Play a short sound when a move or capture is made" checked={soundEnabled} onChange={setSoundEnabled} />
        <ToggleRow label="Haptics" description={hapticsSupported()
            ? 'A short vibration on each move, a stronger one for captures and checks'
            : "Your device or browser doesn't support vibration (iPhone browsers don't)"}
          checked={hapticsEnabled} onChange={(v) => { setHapticsEnabled(v); if (v && hapticsSupported()) { try { navigator.vibrate([28, 60, 22, 50, 22]); } catch { /* ignore */ } } }} />
      </section>

      <section className={vis('play')}>
        <h2 className="text-sm font-black uppercase tracking-wide mb-1" style={{ color: TEXT_MUTED }}>Sound Pack</h2>
        <p className="text-xs mb-3" style={{ color: TEXT_MUTED }}>
          {soundEnabled ? 'Moves, captures, checks, castling, promotions and game end each get their own sound. Tap to preview.' : 'Move Sounds is off — turn it on above to hear these during play.'}
        </p>
        {SOUND_GROUPS.map((grp) => (
        <div key={grp.id} className="mb-3">
        <p className="text-[11px] font-black uppercase tracking-[0.14em] mb-1" style={{ color: grp.id === 'natural' ? CHESSCOM_GREEN : TEXT_MUTED }}>{grp.label}</p>
        <p className="text-[11px] mb-2" style={{ color: TEXT_MUTED }}>{grp.blurb}</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {(Object.keys(SOUND_PACKS) as SoundPack[]).filter((key) => SOUND_PACKS[key].group === grp.id).map((key) => {
            const t = SOUND_PACKS[key];
            const on = soundPack === key;
            return (
              <button key={key} onClick={() => { setSoundPack(key); previewSoundPack(key); }} aria-pressed={on}
                className="rounded-xl px-3 py-2.5 text-left transition-colors"
                style={{ background: on ? 'rgba(255,255,255,0.08)' : BG_CARD, border: `1px solid ${on ? CHESSCOM_GREEN : 'rgba(255,255,255,0.08)'}` }}>
                <span className="flex items-center gap-1.5 text-sm font-bold" style={{ color: TEXT_LIGHT }}>
                  <Volume2 className="w-3.5 h-3.5" style={{ color: on ? CHESSCOM_GREEN : TEXT_MUTED }} /> {t.label}
                </span>
                <span className="mt-0.5 block text-[11px]" style={{ color: TEXT_MUTED }}>{t.blurb}</span>
              </button>
            );
          })}
        </div>
        </div>
        ))}
      </section>

      <button
        onClick={handleSetDefault}
        className="w-full py-3 rounded-xl text-sm font-bold flex items-center justify-center gap-2"
        style={{ background: defaultFlash ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.04)', color: TEXT_LIGHT, border: '1px solid rgba(255,255,255,0.08)' }}
      >
        {defaultFlash ? <Check className="w-4 h-4" /> : <Star className="w-4 h-4" />}
        {defaultFlash ? 'Set as My Default' : 'Set Current Settings as My Default'}
      </button>
      <p className="text-xs text-center" style={{ color: TEXT_MUTED }}>
        Your default is what "Revert to Default" restores, and what new sessions on this device start with.
      </p>
      <p className="text-xs text-center" style={{ color: TEXT_MUTED }}>
        <Link href="/credits" className="underline">Photo credits</Link>
      </p>
      <p className="flex items-center justify-center text-xs" style={{ color: TEXT_MUTED }}>
        <SocialLinks size={18} label="Follow ChessScout.net" />
      </p>
    </div>
  );
}
