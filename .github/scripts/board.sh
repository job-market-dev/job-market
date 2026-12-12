#!/usr/bin/env bash
set -euo pipefail

: "${GH_TOKEN:?нужен PROJECT_TOKEN с доступом к доске}"
: "${REPO:?}"
: "${PROJECT_OWNER:?}"
: "${PROJECT_NUMBER:?}"

read -r -d '' ITEMS_QUERY <<'GRAPHQL' || true
query($owner: String!, $number: Int!, $endCursor: String) {
  organization(login: $owner) {
    projectV2(number: $number) {
      id
      field(name: "Status") {
        ... on ProjectV2SingleSelectField { id options { id name } }
      }
      items(first: 100, after: $endCursor) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          status: fieldValueByName(name: "Status") {
            ... on ProjectV2ItemFieldSingleSelectValue { name }
          }
          content {
            ... on Issue {
              number
              state
              issueType { name }
              repository { nameWithOwner }
              labels(first: 50) { nodes { name } }
            }
          }
        }
      }
    }
  }
}
GRAPHQL

read -r -d '' SET_STATUS_MUTATION <<'GRAPHQL' || true
mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
  updateProjectV2ItemFieldValue(input: {
    projectId: $project, itemId: $item, fieldId: $field,
    value: { singleSelectOptionId: $option }
  }) { projectV2Item { id } }
}
GRAPHQL

load_board() {
  local pages
  pages=$(gh api graphql --paginate --slurp \
    -f query="$ITEMS_QUERY" -f owner="$PROJECT_OWNER" -F number="$PROJECT_NUMBER")
  jq -c --arg repo "$REPO" '
    (.[0].data.organization.projectV2) as $p
    | {
        project: $p.id,
        field: $p.field.id,
        options: ($p.field.options | map({key: (.name | ascii_downcase), value: .id}) | from_entries),
        issues: [
          .[].data.organization.projectV2.items.nodes[]
          | select(.content.repository.nameWithOwner == $repo)
          | {
              item: .id,
              number: .content.number,
              open: (.content.state == "OPEN"),
              status: ((.status.name // "") | ascii_downcase),
              epic: ((.content.issueType.name // "" | ascii_downcase) == "epic"
                or ([.content.labels.nodes[].name] | index("epic") != null))
            }
        ]
      }' <<<"$pages"
}

option_id() {
  jq -r --arg name "${2,,}" '.options[$name] // ""' <<<"$1"
}

set_status() {
  local board=$1 item=$2 option=$3
  gh api graphql -f query="$SET_STATUS_MUTATION" \
    -f project="$(jq -r .project <<<"$board")" \
    -f field="$(jq -r .field <<<"$board")" \
    -f item="$item" -f option="$option" >/dev/null
}

open_blockers() {
  gh api "repos/$REPO/issues/$1/dependencies/blocked_by?per_page=100" \
    --jq '[.[] | select(.state == "open") | "#\(.number)"] | join(", ")'
}

pick() {
  local max_active=$1 board ready in_progress active free picked n blockers item
  board=$(load_board)
  ready=$(option_id "$board" Ready)
  in_progress=$(option_id "$board" "In progress")
  if [ -z "$ready" ] || [ -z "$in_progress" ]; then
    echo "::warning::На доске нет колонок Ready и In progress в поле Status — задачи не берём" >&2
    echo '[]'
    return
  fi
  active=$(jq '[.issues[] | select(.open and (.epic | not) and (.status == "in progress" or .status == "review"))] | length' <<<"$board")
  free=$((max_active - active))
  echo "Задач в In progress и Review: $active из $max_active" >&2
  picked='[]'
  for n in $(jq -r '[.issues[] | select(.open and (.epic | not) and .status == "ready")] | sort_by(.number) | .[].number' <<<"$board"); do
    [ "$free" -gt 0 ] || break
    blockers=$(open_blockers "$n")
    if [ -n "$blockers" ]; then
      echo "#$n ждёт открытые задачи $blockers — пропускаю" >&2
      continue
    fi
    item=$(jq -r --argjson n "$n" '.issues[] | select(.number == $n) | .item' <<<"$board")
    set_status "$board" "$item" "$in_progress"
    picked=$(jq -c --argjson n "$n" '. + [$n]' <<<"$picked")
    free=$((free - 1))
  done
  echo "Берём в работу: $picked" >&2
  echo "$picked"
}

move() {
  local number=$1 status=$2 board option item
  board=$(load_board)
  option=$(option_id "$board" "$status")
  item=$(jq -r --argjson n "$number" '[.issues[] | select(.number == $n) | .item][0] // ""' <<<"$board")
  if [ -z "$option" ]; then
    echo "::warning::На доске нет колонки $status — #$number не перенесён"
    return
  fi
  if [ -z "$item" ]; then
    echo "::warning::#$number нет на доске — не перенесён в $status"
    return
  fi
  set_status "$board" "$item" "$option"
  echo "#$number → $status"
}

case "${1:-}" in
  pick) pick "$2" ;;
  move) move "$2" "$3" ;;
  *) echo "Использование: board.sh pick <лимит> | board.sh move <issue> <колонка>" >&2; exit 2 ;;
esac
