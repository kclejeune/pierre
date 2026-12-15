import type { DiffIndicators } from '@pierre/diffs';
import {
  IconBook,
  IconCheck,
  IconChevronSm,
  IconCodeStyleBars,
  IconCollapsedRow,
  IconColorAuto,
  IconColorDark,
  IconColorLight,
  IconDiffSplit,
  IconDiffUnified,
  IconEllipsis,
  IconExpandAll,
  IconEyeSlash,
  IconFile,
  IconFileTreeFill,
  IconFolder,
  IconGear,
  IconPin,
  IconShare,
  IconSymbolDiffstat,
} from '@pierre/icons';
import { type ColorMode } from '@pierre/theming';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import {
  type CSSProperties,
  memo,
  type ReactNode,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { CHROME_ICON_BUTTON_CLASS } from './chromeButtonStyles';
import { DiffRefsBadge } from './DiffRefsBadge';
import { DiffsHubLogo } from './DiffsHubLogo';
import { DiffUrlForm } from './DiffUrlForm';
import { FileSearchPaletteTrigger } from './FileSearchPaletteTrigger';
import { openPalette } from './PaletteDialog';
import { PullQueueStepper } from './PullQueueStepper';
import { RepoPaletteButton } from './RepoPaletteButton';
import { useChromeThemeProps } from './useChromeThemeProps';
import { useLatestValueRef } from './useLatestValueRef';
import { usePinnedRepos } from './usePinnedRepos';
import { Button } from '@/components/Button';
import { ButtonGroup, ButtonGroupItem } from '@/components/ButtonGroup';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/DropdownMenu';
import { GitHubTokenControl } from '@/components/GitHubTokenControl';
import { Switch } from '@/components/Switch';
import { docsThemeCatalog } from '@/components/themeCatalog';
import { annotationBorderColor } from '@/lib/annotation';
import { cn } from '@/lib/cn';
import type { DiffRefs } from '@/lib/diffRefs';
import { isRepoPinned } from '@/lib/pinnedRepos';
import { diffshubChromeMapping } from '@/lib/theme/diffshubChromeMapping';
import { getDropdownThemeStyle } from '@/lib/theme/dropdownChromeStyle';

type LightThemeName = string;
type DarkThemeName = string;

// What the markdown and collapse toggles say and show, keyed by the current
// state; shared by the header's icon buttons and the phone overflow menu.
const MARKDOWN_VIEW_TOGGLE_LABEL = {
  raw: 'Render markdown files',
  rendered: 'Show raw markdown',
} as const;

const COLLAPSE_TOGGLE = {
  collapsed: { Icon: IconCollapsedRow, label: 'Expand all files' },
  expanded: { Icon: IconExpandAll, label: 'Collapse all files' },
} as const;

const SETTING_ROW_CLASS =
  'w-full flex cursor-pointer items-center justify-between gap-4 px-2 py-1.5 text-sm';

interface HeaderProps {
  className?: string;
  collapseMode: 'expanded' | 'collapsed';
  collapsePatternsText: string;
  colorMode: ColorMode;
  darkThemeName: DarkThemeName;
  diffIndicators: DiffIndicators;
  // The base/head refs the diff compares, shown beside the URL so the
  // direction of the comparison is explicit. Absent for single commits,
  // arbitrary-domain patches, and pull requests, whose overview panel shows
  // the branches instead.
  diffRefs?: DiffRefs | null;
  diffStyle: 'split' | 'unified';
  // The full upstream URL of the loaded diff. Its hostname is shown as a chip
  // beside the URL input (which itself holds only the in-repo shorthand), and
  // it is the target of the open-in-new-tab button — `initialUrl` can be a
  // bare shorthand like `owner/repo#1` that would resolve as a relative href.
  upstreamUrl: string;
  fileTreeAvailable: boolean;
  fileSearchAvailable: boolean;
  fileTreeOverlayOpen: boolean;
  githubTokenActive: boolean;
  initialUrl: string;
  lightThemeName: LightThemeName;
  lineNumbers: boolean;
  markdownView: 'rendered' | 'raw';
  overflow: 'wrap' | 'scroll';
  // "owner/name" of the GitHub repo being viewed, when there is one; enables
  // the pin-to-dashboard toggle. Absent for arbitrary-domain patch URLs.
  pinnableRepo?: string;
  // App-relative path to the repo file browser at this diff's head ref —
  // the diff→tree side of the browse/diff toggle. Absent when the head has
  // no client-resolvable ref (fork compare heads, arbitrary domains).
  browseFilesPath?: string;
  // PR-only review submission control (pending-count badge + verdict panel),
  // provided by the parent so the header stays source-agnostic.
  reviewControl?: ReactNode;
  // Set by commit-range views opened from a pull request so exploration has
  // an explicit route back to the full review context.
  returnToPullPath?: string;
  onClearGitHubToken(): void;
  // Puts edited patterns into effect (see CollapsePatternsField).
  onCollapsePatternsCommit(text: string): void;
  onSaveGitHubToken(token: string): void;
  onToggleCollapseMode(): void;
  onToggleFileTreeOverlay(): void;
  onToggleMarkdownView(): void;
  setColorMode(mode: ColorMode): void;
  setDarkThemeName(name: DarkThemeName): void;
  setDiffIndicators(value: DiffIndicators): void;
  setDiffStyle(style: 'split' | 'unified'): void;
  setLightThemeName(name: LightThemeName): void;
  setLineNumbers(value: boolean): void;
  setOverflow(value: 'wrap' | 'scroll'): void;
  setShowBackgrounds(value: boolean): void;
  showBackgrounds: boolean;
  // Whether comment stepping visits drafts; the menu row is left out when
  // undefined (pages without comment stepping).
  stepThroughDrafts?: boolean;
  setStepThroughDrafts(value: boolean): void;
}

export const DiffsHubHeader = memo(function DiffsHubHeader({
  className,
  collapseMode,
  collapsePatternsText,
  colorMode,
  darkThemeName,
  diffIndicators,
  diffRefs,
  diffStyle,
  upstreamUrl,
  fileTreeAvailable,
  fileSearchAvailable,
  fileTreeOverlayOpen,
  githubTokenActive,
  initialUrl,
  lightThemeName,
  lineNumbers,
  markdownView,
  overflow,
  pinnableRepo,
  browseFilesPath,
  reviewControl,
  returnToPullPath,
  onClearGitHubToken,
  onCollapsePatternsCommit,
  onSaveGitHubToken,
  onToggleCollapseMode,
  onToggleFileTreeOverlay,
  onToggleMarkdownView,
  setColorMode,
  setDarkThemeName,
  setDiffIndicators,
  setDiffStyle,
  setLightThemeName,
  setLineNumbers,
  setOverflow,
  setShowBackgrounds,
  showBackgrounds,
  stepThroughDrafts,
  setStepThroughDrafts,
}: HeaderProps) {
  const [currentUrl, setCurrentUrl] = useState(initialUrl);
  // Only show the external-link button when the input still reflects the
  // committed URL — otherwise we'd be pointing at a draft the user is editing.
  const showExternalLink = currentUrl === initialUrl;
  // Mirror the sidebar's themed chrome so the header bar lives on the same
  // Shiki surface (background, text, icons, borders) instead of the global
  // light/dark palette. Falls back to the diffshub-sidebar-bg CSS variable
  // on first render while the theme is still resolving.
  const { style: headerChromeStyle } = useChromeThemeProps(
    diffshubChromeMapping
  );
  const themeChromeStyle =
    Object.keys(headerChromeStyle).length > 0 ? headerChromeStyle : undefined;
  const dropdownThemeStyle = useMemo(
    () => getDropdownThemeStyle(themeChromeStyle),
    [themeChromeStyle]
  );
  const pinnedRepos = usePinnedRepos();
  const isPinned =
    pinnableRepo != null && isRepoPinned(pinnedRepos.pinned, pinnableRepo);
  // Shared by the 2xl icon buttons and the narrower overflow menu.
  const togglePin =
    pinnableRepo != null && pinnedRepos.hydrated
      ? () => pinnedRepos.toggle(pinnableRepo)
      : undefined;
  const nextDiffStyle = diffStyle === 'split' ? 'unified' : 'split';
  const diffStyleLabel =
    nextDiffStyle === 'unified'
      ? 'Switch to unified view'
      : 'Switch to split view';
  const toggleDiffStyle = () => setDiffStyle(nextDiffStyle);
  const CollapseIcon = COLLAPSE_TOGGLE[collapseMode].Icon;
  return (
    <div
      className={cn(
        'diffshub-theme-bootstrap z-10 contain-layout contain-paint flex flex-wrap md:flex-nowrap items-center gap-2 md:gap-2.5 pt-3 pb-2 px-3 md:py-1.5 border-b border-[var(--color-border-opaque)]',
        // The bar's one rule for palette triggers short on room: shortcut
        // badges (⌘K, ⌘P) wait for xl, the Go to file label for 2xl.
        'max-xl:[&_[data-shortcut-hint]]:hidden max-2xl:[&_[data-palette-label]]:hidden',
        themeChromeStyle == null &&
          'bg-background md:bg-[var(--diffshub-sidebar-bg)]',
        className
      )}
      style={themeChromeStyle}
    >
      <Link
        href="/"
        className="inline-flex shrink-0 transition-transform duration-200 hover:scale-110"
      >
        <DiffsHubLogo />
      </Link>
      {returnToPullPath != null && (
        <Button
          asChild
          variant="ghost"
          size="sm"
          className={cn(CHROME_ICON_BUTTON_CLASS, 'gap-1.5 px-2')}
        >
          <Link href={returnToPullPath}>
            <ArrowLeft className="size-3.5" />
            Back to PR
          </Link>
        </Button>
      )}
      {/* Steps through the /pulls list this diff was opened from; renders
          nothing for diffs reached any other way. */}
      <Suspense fallback={null}>
        <PullQueueStepper />
      </Suspense>
      {/* Narrow widths give way in order: the head/base pills truncate first,
          then the left group clips rather than painting under the actions on
          the right (the URL row itself never collapses). */}
      <div className="order-last flex w-full min-w-0 flex-col gap-2 md:order-none md:mr-auto md:w-auto md:flex-row md:items-center md:gap-3 md:overflow-hidden md:p-0.5">
        <div className="flex min-w-0 items-center gap-1.5 md:shrink-0">
          <UpstreamHostChip url={upstreamUrl} />
          <DiffUrlForm
            initialUrl={initialUrl}
            onUrlChange={setCurrentUrl}
            // The committed value is the short in-repo form, so the input can
            // hug it; the home page keeps the wider default for full URLs.
            inputClassName="w-full md:w-auto md:min-w-[12ch]"
          />
          {/* cmd+K lives beside the address it searches from, apart from the
              right-hand "Go to file". */}
          <RepoPaletteButton />
        </div>
        {diffRefs != null && (
          <DiffRefsBadge
            refs={diffRefs}
            dropdownThemeStyle={dropdownThemeStyle}
          />
        )}
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-between gap-1 md:flex-none md:justify-end md:gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-md"
          aria-pressed={fileTreeOverlayOpen}
          disabled={!fileTreeAvailable}
          title={fileTreeOverlayOpen ? 'Hide file tree' : 'Show file tree'}
          className={cn(CHROME_ICON_BUTTON_CLASS, 'md:hidden')}
          onClick={onToggleFileTreeOverlay}
        >
          <IconFileTreeFill className="size-4 md:size-3" />
        </Button>
        <div className="flex items-center gap-1 md:gap-2">
          {fileSearchAvailable && (
            // Icon-only until xl adds the ⌘P badge and 2xl the label (see
            // the header root); on phones it lives in the overflow menu.
            <FileSearchPaletteTrigger className="max-md:hidden 2xl:w-36" />
          )}
          {togglePin != null && (
            <Button
              type="button"
              variant="ghost"
              size="icon-md"
              aria-pressed={isPinned}
              title={
                isPinned
                  ? `Unpin ${pinnableRepo} from your dashboard`
                  : `Pin ${pinnableRepo} to your dashboard`
              }
              className={cn(
                CHROME_ICON_BUTTON_CLASS,
                'hidden 2xl:flex',
                isPinned && 'text-foreground bg-muted'
              )}
              onClick={togglePin}
            >
              <IconPin className="size-4 md:size-3" />
            </Button>
          )}
          {browseFilesPath != null && (
            <Button
              asChild
              variant="ghost"
              size="icon-md"
              aria-label="Browse files at this ref"
              title="Browse files at this ref"
              className={cn(CHROME_ICON_BUTTON_CLASS, 'hidden 2xl:flex')}
            >
              <Link href={browseFilesPath}>
                <IconFolder className="size-4 md:size-3" />
              </Link>
            </Button>
          )}
          {showExternalLink && (
            <Button
              asChild
              variant="ghost"
              size="icon-md"
              aria-label="Open source in new tab"
              title="Open source in new tab"
              className={cn(CHROME_ICON_BUTTON_CLASS, 'hidden 2xl:flex')}
            >
              <a href={upstreamUrl} target="_blank" rel="noreferrer noopener">
                <IconShare className="size-4 md:size-3" />
              </a>
            </Button>
          )}
          <HeaderOverflowMenu
            browseFilesPath={browseFilesPath}
            collapseMode={collapseMode}
            diffStyleLabel={diffStyleLabel}
            dropdownThemeStyle={dropdownThemeStyle}
            isPinned={isPinned}
            markdownView={markdownView}
            nextDiffStyle={nextDiffStyle}
            onOpenFileSearch={
              fileSearchAvailable ? () => openPalette('file') : undefined
            }
            onToggleCollapseMode={onToggleCollapseMode}
            onToggleDiffStyle={toggleDiffStyle}
            onToggleMarkdownView={onToggleMarkdownView}
            onTogglePin={togglePin}
            upstreamUrl={showExternalLink ? upstreamUrl : undefined}
          />
          <div className="bg-border hidden h-3 w-px md:block" />
          <div className="flex items-center">
            {reviewControl}
            <Button
              type="button"
              variant="ghost"
              size="icon-md"
              title={diffStyleLabel}
              className={cn(CHROME_ICON_BUTTON_CLASS, 'hidden 2xl:flex')}
              onClick={toggleDiffStyle}
            >
              {diffStyle === 'split' ? (
                <IconDiffSplit className="size-4 md:size-3" />
              ) : (
                <IconDiffUnified className="size-4 md:size-3" />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-md"
              aria-pressed={markdownView === 'rendered'}
              title={MARKDOWN_VIEW_TOGGLE_LABEL[markdownView]}
              className={cn(
                CHROME_ICON_BUTTON_CLASS,
                'max-md:hidden',
                markdownView === 'rendered' && 'text-foreground bg-muted'
              )}
              onClick={onToggleMarkdownView}
            >
              <IconBook className="size-4 md:size-3" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-md"
              aria-pressed={collapseMode === 'collapsed'}
              title={COLLAPSE_TOGGLE[collapseMode].label}
              className={cn(CHROME_ICON_BUTTON_CLASS, 'max-md:hidden')}
              onClick={onToggleCollapseMode}
            >
              <CollapseIcon className="size-4 md:size-3" />
            </Button>
            <ThemeDropdown
              colorMode={colorMode}
              darkThemeName={darkThemeName}
              lightThemeName={lightThemeName}
              setColorMode={setColorMode}
              setDarkThemeName={setDarkThemeName}
              setLightThemeName={setLightThemeName}
              themeDropdownStyle={dropdownThemeStyle}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-md"
                  aria-label="Display settings"
                  title="Display settings"
                  className={CHROME_ICON_BUTTON_CLASS}
                >
                  {/* A gear: the menu holds the GitHub token as well as the
                      diff's display settings, and "Aa" didn't read as
                      settings. */}
                  <IconGear className="size-4 md:size-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-72 p-2"
                style={dropdownThemeStyle}
              >
                <GitHubTokenControl
                  active={githubTokenActive}
                  onClear={onClearGitHubToken}
                  onSave={onSaveGitHubToken}
                />
                <div className="bg-border/70 my-2 h-px" />
                <DropdownMenuItem
                  className="cursor-default p-0"
                  onSelect={(e) => e.preventDefault()}
                >
                  <label className={SETTING_ROW_CLASS}>
                    <span className="min-w-0 flex-1">Backgrounds</span>
                    <Switch
                      checked={showBackgrounds}
                      onCheckedChange={setShowBackgrounds}
                    />
                  </label>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-default p-0"
                  onSelect={(e) => e.preventDefault()}
                >
                  <label className={SETTING_ROW_CLASS}>
                    <span className="min-w-0 flex-1">Line numbers</span>
                    <Switch
                      checked={lineNumbers}
                      onCheckedChange={setLineNumbers}
                    />
                  </label>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-default p-0"
                  onSelect={(e) => e.preventDefault()}
                >
                  <label className={SETTING_ROW_CLASS}>
                    <span className="min-w-0 flex-1">Word wrap</span>
                    <Switch
                      checked={overflow === 'wrap'}
                      onCheckedChange={(checked) =>
                        setOverflow(checked ? 'wrap' : 'scroll')
                      }
                    />
                  </label>
                </DropdownMenuItem>
                {stepThroughDrafts != null && (
                  <DropdownMenuItem
                    className="cursor-default p-0"
                    onSelect={(e) => e.preventDefault()}
                  >
                    <label
                      className={SETTING_ROW_CLASS}
                      title="Previous/next comment (p and n) also visits your drafts and pending review comments"
                    >
                      <span className="min-w-0 flex-1">
                        Step through drafts
                      </span>
                      <Switch
                        checked={stepThroughDrafts}
                        onCheckedChange={setStepThroughDrafts}
                      />
                    </label>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  className="w-full px-2 focus:bg-transparent"
                  onSelect={(e) => e.preventDefault()}
                >
                  <span>Indicator style</span>
                  <ButtonGroup
                    aria-label="Indicator style"
                    className="ml-auto"
                    value={diffIndicators}
                    onValueChange={(value) =>
                      setDiffIndicators(value as DiffIndicators)
                    }
                  >
                    <ButtonGroupItem
                      aria-label="Bars"
                      className="w-7 px-0"
                      title="Bars"
                      value="bars"
                    >
                      <IconCodeStyleBars className="size-3" />
                    </ButtonGroupItem>
                    <ButtonGroupItem
                      aria-label="Classic"
                      className="w-7 px-0"
                      title="Classic"
                      value="classic"
                    >
                      <IconSymbolDiffstat className="size-3" />
                    </ButtonGroupItem>
                    <ButtonGroupItem
                      aria-label="None"
                      className="w-7 px-0"
                      title="None"
                      value="none"
                    >
                      <IconEyeSlash className="size-3" />
                    </ButtonGroupItem>
                  </ButtonGroup>
                </DropdownMenuItem>
                <div className="bg-border/70 my-2 h-px" />
                <div className="px-2 py-1.5">
                  <label
                    className="flex flex-col gap-1.5 text-sm"
                    htmlFor="diffshub-collapse-patterns"
                  >
                    <span>Auto-collapse files</span>
                    <CollapsePatternsField
                      text={collapsePatternsText}
                      onCommit={onCollapsePatternsCommit}
                    />
                  </label>
                  <p className="text-muted-foreground mt-1 text-xs">
                    One glob per line, applied on Enter or when you leave the
                    box; matching files load collapsed. `**` crosses directories
                    (`**/go.sum` matches at any depth, including the root), a
                    bare name collapses the whole directory.
                  </p>
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
      <hr className="border-border/80 w-full md:hidden" />
    </div>
  );
});

function renderColorModeIcon(colorMode: ColorMode, className: string) {
  if (colorMode === 'light') return <IconColorLight className={className} />;
  if (colorMode === 'dark') return <IconColorDark className={className} />;
  return <IconColorAuto className={className} />;
}

interface ThemeDropdownProps {
  colorMode: ColorMode;
  darkThemeName: DarkThemeName;
  lightThemeName: LightThemeName;
  setColorMode(mode: ColorMode): void;
  setDarkThemeName(name: DarkThemeName): void;
  setLightThemeName(name: LightThemeName): void;
  themeDropdownStyle?: CSSProperties;
}

// Theme picker shown next to the gear icon. Avoids horizontal sub-menus
// (which overflow on narrow viewports) by re-using the same DropdownMenu
// content for three "views" — main, light theme list, dark theme list —
// switched via local state. The user enters a list by clicking the
// corresponding row, picks a theme, and is returned to the main view. The
// menu auto-resets to the main view whenever it closes so the next open
// always starts from the top.
function ThemeDropdown({
  colorMode,
  darkThemeName,
  lightThemeName,
  setColorMode,
  setDarkThemeName,
  setLightThemeName,
  themeDropdownStyle,
}: ThemeDropdownProps) {
  const [view, setView] = useState<'main' | 'light' | 'dark'>('main');
  // Only offer a reset when at least one slot drifts from the default
  // pierre pair, so the link stays out of the way until it's useful.
  const themesAreCustom =
    lightThemeName !== docsThemeCatalog.defaultLightThemeName ||
    darkThemeName !== docsThemeCatalog.defaultDarkThemeName;
  return (
    // `modal={false}` lets the user scroll and click the code view while the
    // theme picker is open. The default Radix DropdownMenu blocks pointer
    // events outside its content (incl. wheel/scroll), which made the diff
    // feel frozen while previewing themes.
    <DropdownMenu
      modal={false}
      onOpenChange={(open) => {
        if (!open) setView('main');
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-md"
          aria-label="Theme settings"
          title="Theme settings"
          className={CHROME_ICON_BUTTON_CLASS}
        >
          {renderColorModeIcon(colorMode, 'size-4 md:size-3')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-72 p-2"
        style={themeDropdownStyle}
      >
        {view === 'main' ? (
          <>
            <DropdownMenuItem
              className="cursor-default p-0 focus:bg-transparent"
              onSelect={(event) => event.preventDefault()}
            >
              <ButtonGroup
                aria-label="Color mode"
                className="w-full"
                value={colorMode}
                onValueChange={(value) => {
                  if (
                    value === 'system' ||
                    value === 'light' ||
                    value === 'dark'
                  ) {
                    setColorMode(value);
                  }
                }}
              >
                <ButtonGroupItem value="system" className="flex-1">
                  <IconColorAuto className="size-3.5" />
                  Auto
                </ButtonGroupItem>
                <ButtonGroupItem value="light" className="flex-1">
                  <IconColorLight className="size-3.5" />
                  Light
                </ButtonGroupItem>
                <ButtonGroupItem value="dark" className="flex-1">
                  <IconColorDark className="size-3.5" />
                  Dark
                </ButtonGroupItem>
              </ButtonGroup>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="mt-1 flex cursor-pointer items-center gap-2"
              onSelect={(event) => {
                event.preventDefault();
                setView('light');
              }}
            >
              <IconColorLight />
              <span className="min-w-0 flex-1 truncate">{lightThemeName}</span>
              <IconChevronSm
                aria-hidden
                className="text-muted-foreground -rotate-90"
              />
            </DropdownMenuItem>
            <DropdownMenuItem
              className="flex cursor-pointer items-center gap-2"
              onSelect={(event) => {
                event.preventDefault();
                setView('dark');
              }}
            >
              <IconColorDark />
              <span className="min-w-0 flex-1 truncate">{darkThemeName}</span>
              <IconChevronSm
                aria-hidden
                className="text-muted-foreground -rotate-90"
              />
            </DropdownMenuItem>
            {themesAreCustom && (
              <DropdownMenuItem
                className="text-muted-foreground hover:text-foreground mt-1 cursor-pointer justify-center text-xs focus:bg-transparent"
                onSelect={(event) => {
                  event.preventDefault();
                  setLightThemeName(docsThemeCatalog.defaultLightThemeName);
                  setDarkThemeName(docsThemeCatalog.defaultDarkThemeName);
                }}
              >
                Reset to default themes
              </DropdownMenuItem>
            )}
          </>
        ) : (
          <ThemeList
            view={view}
            currentLight={lightThemeName}
            currentDark={darkThemeName}
            onBack={() => setView('main')}
            onPickLight={(theme) => {
              setLightThemeName(theme);
              setColorMode('light');
              setView('main');
            }}
            onPickDark={(theme) => {
              setDarkThemeName(theme);
              setColorMode('dark');
              setView('main');
            }}
          />
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface ThemeListProps {
  view: 'light' | 'dark';
  currentLight: LightThemeName;
  currentDark: DarkThemeName;
  onBack(): void;
  onPickLight(theme: LightThemeName): void;
  onPickDark(theme: DarkThemeName): void;
}

// Inline list of theme names shown after the user enters the light or dark
// "view" from the main panel. The list is keyboard-friendly (each row is a
// DropdownMenuItem) and scrolls in place so it fits inside the same
// dropdown content even on narrow viewports.
function ThemeList({
  view,
  currentLight,
  currentDark,
  onBack,
  onPickLight,
  onPickDark,
}: ThemeListProps) {
  const isLight = view === 'light';
  const themes = docsThemeCatalog.getThemeNames({
    colorScheme: isLight ? 'light' : 'dark',
  });
  const current = isLight ? currentLight : currentDark;
  const HeaderIcon = isLight ? IconColorLight : IconColorDark;
  // Auto-scroll so the currently-selected row sits at the second visible
  // position when the list opens. The current theme lands right under the
  // user's cursor (Radix opens the menu under the trigger) and the row
  // above it makes the previous theme easy to reach with one tap of the
  // up arrow — sequential browsing through themes feels natural without
  // the user having to hunt for the active row first.
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const selectedItemRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const container = scrollContainerRef.current;
    const selected = selectedItemRef.current;
    if (container == null || selected == null) return;
    // `offsetTop` measures from the nearest positioned ancestor, which the
    // scroll container is not — use bounding rects so the math works
    // regardless of where ancestors set `position`. Subtract one row
    // height so the selected row appears as the second-from-top visible
    // row instead of flush with the top.
    const containerTop = container.getBoundingClientRect().top;
    const selectedTop = selected.getBoundingClientRect().top;
    const offsetWithinScroll = selectedTop - containerTop + container.scrollTop;
    const rowHeight = selected.offsetHeight;
    container.scrollTop = Math.max(0, offsetWithinScroll - rowHeight);
  }, [view]);
  return (
    <>
      <DropdownMenuItem
        className="flex cursor-pointer items-center gap-2"
        onSelect={(event) => {
          event.preventDefault();
          onBack();
        }}
      >
        <IconChevronSm
          aria-hidden
          className="text-muted-foreground rotate-90"
        />
        <HeaderIcon />
        <span className="flex-1 truncate">
          {isLight ? 'Light theme' : 'Dark theme'}
        </span>
      </DropdownMenuItem>
      <div
        ref={scrollContainerRef}
        className="cv-mini-scrollbar mt-1 max-h-[320px] overflow-y-auto overscroll-contain"
      >
        {themes.map((theme) => (
          <DropdownMenuItem
            key={theme}
            ref={current === theme ? selectedItemRef : undefined}
            onSelect={(event) => {
              event.preventDefault();
              if (isLight) {
                onPickLight(theme);
              } else {
                onPickDark(theme);
              }
            }}
            selected={current === theme}
          >
            <span className="flex-1 truncate">{theme}</span>
            {current === theme ? (
              <IconCheck className="ml-auto" />
            ) : (
              <div className="ml-2 h-4 w-4" />
            )}
          </DropdownMenuItem>
        ))}
      </div>
    </>
  );
}

// The instance the loaded diff came from, as a bare hostname. The URL input
// next to it holds only the in-repo shorthand, so this is where github.com vs
// a GHE deployment is told apart; it links to the upstream page so copying
// or opening the full URL stays one click.
function UpstreamHostChip({ url }: { url: string }) {
  const host = useMemo(() => {
    try {
      return new URL(url).hostname;
    } catch {
      return null;
    }
  }, [url]);
  if (host == null) {
    return null;
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={`Open on ${host}`}
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring hidden h-6 shrink-0 items-center rounded-md border border-[var(--diffshub-card-border,var(--color-border))] bg-[var(--diffshub-card-bg,var(--color-muted))] px-1.5 font-mono text-[11px] outline-none hover:bg-[var(--diffshub-card-hover-bg,var(--color-muted))] focus-visible:ring-2 lg:inline-flex"
    >
      {host}
    </a>
  );
}

interface HeaderOverflowMenuProps {
  browseFilesPath?: string;
  collapseMode: 'expanded' | 'collapsed';
  diffStyleLabel: string;
  dropdownThemeStyle?: CSSProperties;
  isPinned: boolean;
  markdownView: 'rendered' | 'raw';
  nextDiffStyle: 'split' | 'unified';
  // Unset when the diff has no file list to search yet.
  onOpenFileSearch?(): void;
  onToggleCollapseMode(): void;
  onToggleDiffStyle(): void;
  onToggleMarkdownView(): void;
  // Unset when the diff has no pinnable repo (or pins are still loading).
  onTogglePin?(): void;
  // Unset when the URL input holds an uncommitted draft.
  upstreamUrl?: string;
}

const MENU_ITEM_CLASS = 'flex cursor-pointer items-center gap-2';

// Below the 2xl breakpoint the header has no room for every secondary action
// beside the URL and the review controls (whose PR title widens at xl), so
// pinning, browsing the ref, opening the upstream page, and the split/unified
// toggle collapse into this menu; from 2xl up they show as individual icon
// buttons instead. On phones it also takes Go to file and the markdown and
// collapse toggles, which have no room in the single row of actions.
function HeaderOverflowMenu({
  browseFilesPath,
  collapseMode,
  diffStyleLabel,
  dropdownThemeStyle,
  isPinned,
  markdownView,
  nextDiffStyle,
  onOpenFileSearch,
  onToggleCollapseMode,
  onToggleDiffStyle,
  onToggleMarkdownView,
  onTogglePin,
  upstreamUrl,
}: HeaderOverflowMenuProps) {
  const CollapseIcon = COLLAPSE_TOGGLE[collapseMode].Icon;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-md"
          aria-label="More actions"
          title="More actions"
          className={cn(CHROME_ICON_BUTTON_CLASS, '2xl:hidden')}
        >
          <IconEllipsis className="size-4 md:size-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="w-56"
        style={dropdownThemeStyle}
      >
        {onOpenFileSearch != null && (
          <DropdownMenuItem
            className={cn(MENU_ITEM_CLASS, 'md:hidden')}
            onSelect={onOpenFileSearch}
          >
            <IconFile className="size-3.5" />
            Go to file
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          className={cn(MENU_ITEM_CLASS, 'md:hidden')}
          onSelect={onToggleMarkdownView}
        >
          <IconBook className="size-3.5" />
          {MARKDOWN_VIEW_TOGGLE_LABEL[markdownView]}
        </DropdownMenuItem>
        <DropdownMenuItem
          className={cn(MENU_ITEM_CLASS, 'md:hidden')}
          onSelect={onToggleCollapseMode}
        >
          <CollapseIcon className="size-3.5" />
          {COLLAPSE_TOGGLE[collapseMode].label}
        </DropdownMenuItem>
        {onTogglePin != null && (
          <DropdownMenuItem className={MENU_ITEM_CLASS} onSelect={onTogglePin}>
            <IconPin className="size-3.5" />
            {isPinned ? 'Unpin from dashboard' : 'Pin to dashboard'}
          </DropdownMenuItem>
        )}
        {browseFilesPath != null && (
          <DropdownMenuItem asChild className={MENU_ITEM_CLASS}>
            <Link href={browseFilesPath}>
              <IconFolder className="size-3.5" />
              Browse files at this ref
            </Link>
          </DropdownMenuItem>
        )}
        {upstreamUrl != null && (
          <DropdownMenuItem asChild className={MENU_ITEM_CLASS}>
            <a href={upstreamUrl} target="_blank" rel="noreferrer noopener">
              <IconShare className="size-3.5" />
              Open source in new tab
            </a>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          className={MENU_ITEM_CLASS}
          onSelect={onToggleDiffStyle}
        >
          {nextDiffStyle === 'unified' ? (
            <IconDiffUnified className="size-3.5" />
          ) : (
            <IconDiffSplit className="size-3.5" />
          )}
          {diffStyleLabel}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// The display settings menu's auto-collapse textarea. It edits a local
// draft of `text` (the patterns in effect) and hands it to `onCommit` when a
// line is finished with Enter, when it loses focus, and when it unmounts:
// the menu closing removes it without a blur, and so does leaving the page.
// When `text` changes from outside (patterns restored from the server), the
// draft follows it; a commit of the draft itself leaves the draft alone.
function CollapsePatternsField({
  onCommit,
  text,
}: {
  onCommit(text: string): void;
  text: string;
}) {
  const [draft, setDraft] = useState(text);
  const [seenText, setSeenText] = useState(text);
  if (seenText !== text) {
    setSeenText(text);
    setDraft(text);
  }
  const draftRef = useLatestValueRef(draft);
  const commitRef = useLatestValueRef(onCommit);
  useEffect(
    () => () => commitRef.current(draftRef.current),
    [commitRef, draftRef]
  );
  return (
    <textarea
      id="diffshub-collapse-patterns"
      value={draft}
      rows={2}
      spellCheck={false}
      placeholder={'vendor/**\n*.pb.go'}
      className={`field-sizing-content max-h-40 w-full resize-none rounded-md border ${annotationBorderColor} bg-transparent px-2 py-1.5 font-mono text-xs text-inherit placeholder:text-[var(--diffshub-popover-muted-fg,var(--color-muted-foreground))] focus:outline-none`}
      onChange={({ currentTarget, nativeEvent }) => {
        setDraft(currentTarget.value);
        // Enter finishes a line: commit with the new line break included.
        if ((nativeEvent as InputEvent).inputType === 'insertLineBreak') {
          onCommit(currentTarget.value);
        }
      }}
      onBlur={({ currentTarget }) => onCommit(currentTarget.value)}
      // Keep typing (incl. spaces/letters) inside the textarea instead of
      // triggering Radix menu typeahead or item activation.
      onKeyDown={(event) => event.stopPropagation()}
    />
  );
}
