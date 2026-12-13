/**
 * Pure sort state reducer and defaults shared across ModelSelector and ModelPicker.
 *
 * Default sort is filter level (Content: Uncensored > Open > Mainstream), then
 * Intelligence (Brilliant > Smart > Quick), matching Media Studio's default
 * filter-level grouping.
 */

import {
  ContentLevel,
  ModelSelectionType,
  ModelSortDirection,
  type ModelSortDirectionValue,
  ModelSortField,
  ModelSortFieldOptions,
  type ModelSortFieldValue,
} from "../../skills/enum";
import type { AnyRoleModelSelection } from "../selection";

export type SortField = typeof ModelSortFieldValue;
export type SortDirection = typeof ModelSortDirectionValue;

export interface ModelSortState {
  sortBy: SortField | undefined;
  sortDirection: SortDirection | undefined;
  sortBy2: SortField | undefined;
  sortDirection2: SortDirection | undefined;
}

export type ModelSortAction =
  | { type: "selectPrimary"; field: SortField }
  | { type: "selectSecondary"; field: SortField }
  | { type: "removePrimary" }
  | { type: "removeSecondary" }
  | { type: "resetDefault" };

/** Filter-level groups lead with the least filtered models. */
export const CONTENT_GROUP_ORDER = [
  ContentLevel.UNCENSORED,
  ContentLevel.OPEN,
  ContentLevel.MAINSTREAM,
] as const;

/**
 * Initial direction when selecting a sort field:
 * - Content: DESC (Uncensored > Open > Mainstream)
 * - Intelligence: DESC (Brilliant > Smart > Quick)
 * - Price: ASC (cheapest first)
 */
export const DEFAULT_SORT_DIRECTION: Record<SortField, SortDirection> = {
  [ModelSortField.CONTENT]: ModelSortDirection.DESC,
  [ModelSortField.INTELLIGENCE]: ModelSortDirection.DESC,
  [ModelSortField.PRICE]: ModelSortDirection.ASC,
};

/** Default sort everywhere the shared model selector opens without a saved filter sort. */
export const DEFAULT_MODEL_SORT: Required<ModelSortState> = {
  sortBy: ModelSortField.CONTENT,
  sortDirection: ModelSortDirection.DESC,
  sortBy2: ModelSortField.INTELLIGENCE,
  sortDirection2: ModelSortDirection.DESC,
};

function flipDirection(direction: SortDirection | undefined): SortDirection {
  return direction === ModelSortDirection.ASC
    ? ModelSortDirection.DESC
    : ModelSortDirection.ASC;
}

/**
 * Pure reducer for two-level model sort state:
 * - Clicking the active primary/secondary option toggles its direction.
 * - Clicking an inactive primary option selects it with its default direction,
 *   preserving secondary unless it matches the new primary.
 * - Clicking an inactive secondary option selects it with its default direction
 *   without touching the primary sort.
 * - Removing the primary chip promotes secondary (if any) or clears sort.
 * - Removing the secondary chip clears only secondary.
 */
export function modelSortReducer(
  state: ModelSortState,
  action: ModelSortAction,
): ModelSortState {
  switch (action.type) {
    case "selectPrimary": {
      if (state.sortBy === action.field) {
        return {
          ...state,
          sortDirection: flipDirection(
            state.sortDirection ?? DEFAULT_SORT_DIRECTION[action.field],
          ),
        };
      }
      const collidesWithSecondary = state.sortBy2 === action.field;
      return {
        sortBy: action.field,
        sortDirection: DEFAULT_SORT_DIRECTION[action.field],
        sortBy2: collidesWithSecondary ? undefined : state.sortBy2,
        sortDirection2: collidesWithSecondary
          ? undefined
          : state.sortDirection2,
      };
    }

    case "selectSecondary": {
      if (!state.sortBy || action.field === state.sortBy) {
        return state;
      }
      if (state.sortBy2 === action.field) {
        return {
          ...state,
          sortDirection2: flipDirection(
            state.sortDirection2 ?? DEFAULT_SORT_DIRECTION[action.field],
          ),
        };
      }
      return {
        ...state,
        sortBy2: action.field,
        sortDirection2: DEFAULT_SORT_DIRECTION[action.field],
      };
    }

    case "removePrimary": {
      if (state.sortBy2) {
        return {
          sortBy: state.sortBy2,
          sortDirection:
            state.sortDirection2 ?? DEFAULT_SORT_DIRECTION[state.sortBy2],
          sortBy2: undefined,
          sortDirection2: undefined,
        };
      }
      return {
        sortBy: undefined,
        sortDirection: undefined,
        sortBy2: undefined,
        sortDirection2: undefined,
      };
    }

    case "removeSecondary": {
      return {
        ...state,
        sortBy2: undefined,
        sortDirection2: undefined,
      };
    }

    case "resetDefault": {
      return { ...DEFAULT_MODEL_SORT };
    }

    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

/** THEN options exclude only the active primary sort field. */
export function getSecondarySortOptions(
  sortBy: SortField | undefined,
): typeof ModelSortFieldOptions {
  if (!sortBy) {
    return [];
  }
  return ModelSortFieldOptions.filter((option) => option.value !== sortBy);
}

/** Extract normalized sort fields directly from a selection. */
export function extractSortState(
  selection:
    | Pick<
        AnyRoleModelSelection,
        "sortBy" | "sortDirection" | "sortBy2" | "sortDirection2"
      >
    | null
    | undefined,
): ModelSortState {
  const sortBy = selection?.sortBy;
  if (!sortBy) {
    return {
      sortBy: undefined,
      sortDirection: undefined,
      sortBy2: undefined,
      sortDirection2: undefined,
    };
  }
  const sortDirection =
    selection.sortDirection ?? DEFAULT_SORT_DIRECTION[sortBy];
  const rawSortBy2 =
    selection.sortBy2 && selection.sortBy2 !== sortBy
      ? selection.sortBy2
      : undefined;
  const sortDirection2 = rawSortBy2
    ? (selection.sortDirection2 ?? DEFAULT_SORT_DIRECTION[rawSortBy2])
    : undefined;
  return {
    sortBy,
    sortDirection,
    sortBy2: rawSortBy2,
    sortDirection2,
  };
}

/**
 * Resolve initial sort state when opening the selector:
 * - Saved FILTERS selections keep their explicit sort order (it picks the auto model).
 * - Everything else (MANUAL picks, skill defaults with a pinned manual model,
 *   empty selections) opens with DEFAULT_MODEL_SORT (Content DESC, then Intelligence DESC).
 */
export function resolveInitialModelSort(
  selection: AnyRoleModelSelection | null | undefined,
): ModelSortState {
  if (
    selection &&
    selection.selectionType === ModelSelectionType.FILTERS &&
    selection.sortBy
  ) {
    return extractSortState(selection);
  }
  return { ...DEFAULT_MODEL_SORT };
}

/**
 * Sort to use when the selector switches from skill-based to Filter-Based.
 * A NEW selection (create favorite, new skill variant) starts from
 * DEFAULT_MODEL_SORT; editing an existing one keeps the current sort.
 */
export function resolveFiltersSwitchSort(params: {
  current: ModelSortState;
  newSelection: boolean;
  fromSkillBased: boolean;
}): ModelSortState {
  return params.newSelection && params.fromSkillBased
    ? { ...DEFAULT_MODEL_SORT }
    : params.current;
}

export function sortStatesEqual(a: ModelSortState, b: ModelSortState): boolean {
  return (
    a.sortBy === b.sortBy &&
    a.sortDirection === b.sortDirection &&
    a.sortBy2 === b.sortBy2 &&
    a.sortDirection2 === b.sortDirection2
  );
}

/**
 * True when two selections are equivalent (including filter ranges and sort).
 * Prevents a user's filter/sort override from being mistaken for an unchanged
 * skill default just because both share the same manualModelId.
 */
export function selectionsMatch(
  a: AnyRoleModelSelection | null | undefined,
  b: AnyRoleModelSelection | null | undefined,
): boolean {
  if (!a || !b) {
    return false;
  }
  if (a.selectionType !== b.selectionType) {
    return false;
  }
  if (
    a.selectionType === ModelSelectionType.MANUAL &&
    b.selectionType === ModelSelectionType.MANUAL &&
    a.manualModelId !== b.manualModelId
  ) {
    return false;
  }
  return (
    a.intelligenceRange?.min === b.intelligenceRange?.min &&
    a.intelligenceRange?.max === b.intelligenceRange?.max &&
    a.priceRange?.min === b.priceRange?.min &&
    a.priceRange?.max === b.priceRange?.max &&
    a.contentRange?.min === b.contentRange?.min &&
    a.contentRange?.max === b.contentRange?.max &&
    a.sortBy === b.sortBy &&
    a.sortDirection === b.sortDirection &&
    a.sortBy2 === b.sortBy2 &&
    a.sortDirection2 === b.sortDirection2
  );
}
