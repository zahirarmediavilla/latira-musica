"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { zoneChipLabel, type LaEvent } from "@/lib/types";
import {
  type Filters,
  applyFilters,
  countActive,
  emptyFilters,
  filtersActive,
  groupByDay,
} from "@/lib/filtering";
import { track, AnalyticsEvent } from "@/lib/analytics";
import { dayNumber, monthAbbr } from "@/lib/format";
import { FILTER_ROW_H } from "@/lib/layout";
import { Header, SPRING } from "./Header";
import { EventList } from "./EventList";
import { RemovableTag } from "./Chip";
import { FiltersOverlay } from "./FiltersOverlay";

const CHIP_LABELS: Record<string, string> = {
  finde: "El finde",
  semana: "Esta semana",
  mes: "Este mes",
};

function dateFilterLabel(f: Filters): string | null {
  if (f.chip) return CHIP_LABELS[f.chip];
  if (f.from && f.to) {
    if (f.from === f.to) return `${dayNumber(f.from)} ${monthAbbr(f.from)}`;
    return `${dayNumber(f.from)}–${dayNumber(f.to)} ${monthAbbr(f.to)}`;
  }
  if (f.from) return `${dayNumber(f.from)} ${monthAbbr(f.from)}`;
  return null;
}

// Foto de los filtros aplicados para el evento `aplicar-filtros` / `filtros-sin-resultados`.
function filtersData(f: Filters) {
  return {
    fecha:
      f.chip ??
      (f.from ? (f.to && f.to !== f.from ? "rango" : "dia") : "cualquiera"),
    zonas: f.zones.join(", ") || "ninguna",
    generos: f.genres.join(", ") || "ninguno",
    n_filtros: countActive(f),
  };
}

// Filters persist while navigating to a detail and back (within the session).
// Held at module scope so a remount of HomeView restores them synchronously
// — only mutated client-side, so it never affects SSR/hydration.
let persistedFilters: Filters = emptyFilters;

export function HomeView({ events }: { events: LaEvent[] }) {
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Filters>(persistedFilters);
  const [filterOpen, setFilterOpen] = useState(false);
  // El buscador va oculto por defecto; se despliega desde la lupa.
  const [searchOpen, setSearchOpen] = useState(false);
  // El listado scrollea dentro de este contenedor (no el documento): el shell
  // raíz es fijo, así el navegador no muestra/oculta su barra al abrir overlays.
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    persistedFilters = filters;
  }, [filters]);

  // Al volver a la home desde una ficha abierta en directo (deep link/Google),
  // `BackHeader` deja el id del evento en sessionStorage para dejarnos justo a su
  // altura (la home se monta de cero, no conserva scroll como en el overlay).
  // Se ejecuta solo al montar y se consume el id, así el flujo normal (overlay)
  // no se ve afectado.
  useEffect(() => {
    let id: string | null = null;
    try {
      id = sessionStorage.getItem("latira:home-scroll-to");
      if (id) sessionStorage.removeItem("latira:home-scroll-to");
    } catch {
      /* storage bloqueado: nos quedamos arriba */
    }
    if (!id) return;
    const scroller = scrollRef.current;
    const el = scroller?.querySelector<HTMLElement>(`#ev-${id}`);
    if (!scroller || !el) return; // evento no listado (p. ej. ya pasado): arriba
    const top =
      el.getBoundingClientRect().top -
      scroller.getBoundingClientRect().top +
      scroller.scrollTop;
    scroller.scrollTo({ top: Math.max(0, top - 8), behavior: "auto" });
  }, []);

  const searching = query.trim().length > 0;
  const filtered = useMemo(
    () => applyFilters(events, filters, query),
    [events, filters, query],
  );
  const groups = useMemo(() => groupByDay(filtered), [filtered]);

  // La tira azul de filtros crece/decrece con muelle (mismo gesto que la barra
  // de búsqueda), así que no se monta/desmonta: siempre está y anima su altura.
  const showFilters = filtersActive(filters) && !searchOpen;
  // Guardamos los últimos filtros activos para que los chips no desaparezcan de
  // golpe mientras la tira se recoge (patrón de estado derivado, como el
  // `lastCount` de la barra azul del Header).
  const [lastFilters, setLastFilters] = useState(filters);
  if (showFilters && filters !== lastFilters) setLastFilters(filters);
  const stripFilters = showFilters ? filters : lastFilters;
  const dateLabel = dateFilterLabel(stripFilters);

  // `buscar` con debounce: el buscador filtra en vivo, así que registramos el
  // término ya "asentado" (al parar de teclear ~0,8 s), no cada tecla. El nº de
  // resultados se lee de un ref sincronizado (no se puede tocar en render).
  const filteredLenRef = useRef(filtered.length);
  useEffect(() => {
    filteredLenRef.current = filtered.length;
  }, [filtered]);
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    const t = window.setTimeout(() => {
      const resultados = filteredLenRef.current;
      track(AnalyticsEvent.buscar, { query: q, resultados });
      if (resultados === 0)
        track(AnalyticsEvent.busquedaSinResultados, { query: q });
    }, 800);
    return () => window.clearTimeout(t);
  }, [query]);

  return (
    <>
      <Header
        query={query}
        onQueryChange={setQuery}
        searchOpen={searchOpen}
        onToggleSearch={() => {
          if (searchOpen) {
            setSearchOpen(false);
            setQuery(""); // al cerrar, se limpia la búsqueda
          } else {
            setSearchOpen(true);
          }
          // Al abrir/cerrar la búsqueda, volver arriba del listado (el contenido
          // cambia de altura, así que sin esto el scroll quedaría descolgado).
          scrollRef.current?.scrollTo(0, 0);
        }}
        onFilter={() => {
          setFilterOpen(true);
          track(AnalyticsEvent.abrirFiltros);
        }}
        onLogoClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })}
        resultCount={searching ? filtered.length : null}
        filterCount={countActive(filters)}
      />

      {/* Tira azul de filtros: crece hasta FILTER_ROW_H con muelle al aplicar
          filtros y vuelve sola al vaciarse. Un único elemento (no un
          intercambio) para que la altura anime, igual que la barra de búsqueda
          del Header. */}
      <div
        className="z-20 overflow-hidden bg-blue"
        style={{
          height: showFilters ? FILTER_ROW_H : 0,
          transition: `height 420ms ${SPRING}`,
        }}
        aria-hidden={!showFilters}
      >
        <div className="no-scrollbar flex gap-2 overflow-x-auto px-5 pb-4 pt-2">
          {dateLabel && (
            <RemovableTag
              label={dateLabel}
              onRemove={() => {
                setFilters((f) => ({ ...f, chip: null, from: null, to: null }));
                track(AnalyticsEvent.quitarFiltro, { tipo: "fecha" });
              }}
            />
          )}
          {stripFilters.zones.map((z) => (
            <RemovableTag
              key={z}
              label={zoneChipLabel(z)}
              onRemove={() => {
                setFilters((f) => ({ ...f, zones: f.zones.filter((x) => x !== z) }));
                track(AnalyticsEvent.quitarFiltro, { tipo: "zona" });
              }}
            />
          ))}
          {stripFilters.genres.map((g) => (
            <RemovableTag
              key={g}
              label={g}
              onRemove={() => {
                setFilters((f) => ({ ...f, genres: f.genres.filter((x) => x !== g) }));
                track(AnalyticsEvent.quitarFiltro, { tipo: "genero" });
              }}
            />
          ))}
        </div>
      </div>

      <main
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        style={{ WebkitOverflowScrolling: "touch" }}
      >
      {searchOpen && !searching ? (
        // Buscador desplegado y vacío: apoyo en lugar del listado (mismo estilo
        // que No-resultados).
        <div className="px-8 pt-20 text-center">
          <p className="text-lg text-muted">Busca por eventos, artistas o recinto</p>
        </div>
      ) : groups.length === 0 ? (
        <div className="px-8 pt-20 text-center">
          <p className="text-lg text-muted">
            {searching
              ? `No encontramos nada por “${query.trim()}”`
              : "No hay eventos con estos filtros"}
          </p>
          {filtersActive(filters) && !searching && (
            <button
              type="button"
              onClick={() => {
                setFilters(emptyFilters);
                track(AnalyticsEvent.quitarTodosFiltros);
              }}
              className="mt-4 text-sm font-semibold text-blue"
            >
              Quitar filtros
            </button>
          )}
        </div>
      ) : (
        <EventList groups={groups} dateTop={0} />
      )}
      </main>

      {filterOpen && (
        <FiltersOverlay
          initial={filters}
          events={events}
          onApply={(f) => {
            setFilters(f);
            setFilterOpen(false);
            // Show the freshly filtered list from the top, not at the old scroll.
            window.scrollTo(0, 0);
            const d = filtersData(f);
            track(AnalyticsEvent.aplicarFiltros, d);
            // Popularidad por filtro individual: un evento por valor activo, para
            // que Umami los pueda rankear (los strings combinados de
            // `aplicar-filtros` no se ordenan por zona/género suelto).
            f.zones.forEach((z) =>
              track(AnalyticsEvent.usarFiltro, { tipo: "zona", valor: z }),
            );
            f.genres.forEach((g) =>
              track(AnalyticsEvent.usarFiltro, { tipo: "genero", valor: g }),
            );
            if (d.fecha !== "cualquiera")
              track(AnalyticsEvent.usarFiltro, { tipo: "fecha", valor: d.fecha });
            // Combinación de filtros que deja la agenda vacía (respetando la
            // búsqueda activa, igual que la lista visible).
            if (filtersActive(f) && applyFilters(events, f, query).length === 0) {
              track(AnalyticsEvent.filtrosSinResultados, {
                fecha: d.fecha,
                zonas: d.zonas,
                generos: d.generos,
              });
            }
          }}
          onClose={() => setFilterOpen(false)}
        />
      )}
    </>
  );
}
