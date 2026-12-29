import {
  Network,
  Camera,
  ChevronDown,
  Clapperboard,
  CodeXml,
  Columns2,
  Ellipsis,
  Film,
  GitBranch,
  Workflow,
  PanelLeft,
  PanelRight,
  PanelBottom,
  Scan,
  LayoutDashboard,
  Settings2,
  LayoutGrid,
  Search,
  RotateCcw,
  ListChecks,
} from "lucide-react";
import type { Project } from "../../shared";
import { Mark, type T } from "../ui";
import { DropdownMenu, SegmentedControl, Dialog, Button } from "./index";
import { type Options, type View, resetLayout } from "./layout";
import { useState } from "react";
export type Navigation = {
  t: T;
  catalog: Project[];
  project?: Project;
  area: number;
  view: View;
  switchTo: (v: View) => void;
  section: (v: number) => void;
  openProject: (id: number, shot?: number) => void;
  route: (n: number) => void;
  options: Options;
  patch: (p: Partial<Options>) => void;
  toggle: (k: "left" | "right" | "bottom" | "focus") => void;
  shot: (p: Project) => void;
  palette: (v: string) => void;
};
export function Bar({
  project: p,
  catalog,
  t,
  openProject,
  route,
  section,
  area,
  switchTo,
  view,
  toggle,
  shot,
  palette,
  patch,
}: Navigation) {
  if (!p) return null;
  const compare =
    view === "timeline" || view === "gallery" || view === "compare";
  const secondary = [
    ["Git", GitBranch],
    [t("Варианты", "Variants"), Workflow],
    ["Studio", Clapperboard],
    [t("Обзор", "Overview"), LayoutDashboard],
    ["AI Context", Network],
  ] as const;
  const action = (i: number) => {
    const [title, Icon] = secondary[i];
    return (
      <button
        key={i}
        title={title + " · Alt+" + (i + 2)}
        className={area === (i === 4 ? 6 : i + 1) ? "current" : ""}
        onClick={() =>
          i === 4 && !area
            ? window.dispatchEvent(new Event("ark-current"))
            : section(i === 4 ? 6 : i + 1)
        }
      >
        <Icon />
        <span>{title}</span>
      </button>
    );
  };
  return (
    <>
      <button
        className="backHome"
        title={t("Все проекты", "All projects")}
        onClick={() => route(0)}
      >
        <Mark />
        <strong>Rewind</strong>
      </button>
      <DropdownMenu
        className="switchProject"
        title={p.name}
        icon={
          <>
            <b className="crumb">{p.name}</b>
            <ChevronDown />
          </>
        }
      >
        {catalog.map((a) => (
          <button
            key={a.id}
            className={a.id === p.id ? "current" : ""}
            onClick={() => openProject(a.id)}
          >
            {a.name}
          </button>
        ))}
        <hr />
        <button onClick={() => route(0)}>
          {t("Все проекты", "All projects")}
        </button>
      </DropdownMenu>
      <SegmentedControl className="modes">
        <button
          className={!area && view === "code" ? "current" : ""}
          onClick={() => switchTo("code")}
          title={t("Код", "Code")}
        >
          <CodeXml />
          <span>{t("Код", "Code")}</span>
        </button>
        <button
          title={t("Лента", "Timeline")}
          className={
            "visualOpen " +
            (!area && ["timeline", "gallery"].includes(view) ? "current" : "")
          }
          onClick={() => switchTo("timeline")}
        >
          <Film />
          <span>{t("Лента", "Timeline")}</span>
        </button>
        <button
          title={t("Сравнение", "Compare")}
          className={
            !area && ["compare", "diff"].includes(view) ? "current" : ""
          }
          onClick={() => switchTo(compare ? "compare" : "diff")}
        >
          <Columns2 />
          <span>{t("Сравнение", "Compare")}</span>
        </button>
      </SegmentedControl>
      <div className="projectModes">{[0, 1, 2, 4].map(action)}</div>
      <DropdownMenu
        title={t("Дополнительно", "More")}
        className="moreActions"
        icon={<Ellipsis />}
      >
        <div className="smallActions">{[0, 1, 2, 4].map(action)}</div>
        {action(3)}
        <button
          className={area === 7 ? "current" : ""}
          onClick={() => section(7)}
        >
          <ListChecks />
          {t("Регрессия", "Regression")}
        </button>
        <button onClick={() => switchTo("gallery")}>
          <LayoutGrid />
          {t("Галерея", "Gallery")}
        </button>
        <button onClick={() => switchTo("diff")}>
          <CodeXml />
          {t("Сравнить код", "Compare code")}
          <kbd>Alt+1</kbd>
        </button>
        <button onClick={() => switchTo("compare")}>
          <Columns2 />
          {t("Сравнить кадры", "Compare images")}
        </button>
        <hr />
        <button onClick={() => palette("all")}>
          <Search />
          {t("Команды", "Commands")}
          <kbd>Ctrl+K</kbd>
        </button>
        {!area && (
          <>
            {(
              [
                ["left", PanelLeft, t("Дерево", "Explorer"), "B"],
                ["right", PanelRight, t("Инспектор", "Inspector"), "Alt+B"],
                ["bottom", PanelBottom, t("Шкала", "Rail"), "J"],
                ["focus", Scan, t("Фокус", "Focus"), "Shift+F"],
              ] as const
            ).map(([k, Icon, label, key]) => (
              <button key={k} onClick={() => toggle(k)}>
                <Icon />
                {label}
                <kbd>Ctrl+{key}</kbd>
              </button>
            ))}
            <button
              onClick={() => {
                resetLayout();
                patch({ left: true, right: true, bottom: true, mirror: false });
              }}
            >
              <RotateCcw />
              {t("Сбросить панели", "Reset panels")}
            </button>
          </>
        )}
        <button onClick={() => route(4)}>
          <Settings2 />
          {t("Настройки", "Settings")}
        </button>
      </DropdownMenu>
      <button
        className="primary newShot"
        title={t("Сохранить точку", "Snapshot") + " · Ctrl+Shift+S"}
        onClick={() => shot(p)}
      >
        <Camera />
        <span>{t("Сохранить точку", "Snapshot")}</span>
      </button>
    </>
  );
}
export function SnapshotDialog({
  p,
  t,
  close,
  done,
  report,
}: {
  p: Project;
  t: T;
  close: () => void;
  done: () => void;
  report: (e: unknown) => void;
}) {
  const [busy, wait] = useState(false);
  return (
    <Dialog
      t={t}
      heading={t("Новая точка", "New snapshot") + " · " + p.name}
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="saveShot"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          wait(true);
          try {
            await window.ark.run({
              op: "snapshot",
              id: p.id,
              label:
                String(new FormData(e.currentTarget).get("name")).trim() ||
                t("Вручную", "Manual"),
            });
            done();
          } catch (e) {
            close();
            report(e);
          } finally {
            wait(false);
          }
        }}
      >
        <input
          name="name"
          autoFocus
          maxLength={120}
          placeholder={t("Название точки", "Snapshot name")}
        />
        <Button loading={busy} type="submit" className="primary">
          <Camera />
          {t("Сохранить точку", "Snapshot")}
        </Button>
      </form>
    </Dialog>
  );
}
