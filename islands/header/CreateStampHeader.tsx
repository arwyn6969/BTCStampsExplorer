/* ===== CREATE STAMP HEADER ===== */
import { SelectorButtons } from "$button";
import { InfoButton } from "$islands/button/InfoButton.tsx";
import { StampCreateClassicInfo } from "$islands/modal/info/StampCreateClassicInfo.tsx";
import { StampCreatePoshInfo } from "$islands/modal/info/StampCreatePoshInfo.tsx";
import { StampCreateRecursiveInfo } from "$islands/modal/info/StampCreateRecursiveInfo.tsx";
import { ModalInfo } from "$islands/modal/info/ModalInfo.tsx";
import { ScrollFadeRow } from "$layout";
import { useSSRSafeNavigation } from "$lib/hooks/useSSRSafeNavigation.ts";
import { getClientChainId } from "$lib/utils/chain/clientChain.ts";
import {
  ECX_CREATE_TYPE_LABELS,
  isEcxGatedPath,
} from "$lib/utils/chain/ecxGate.ts";
import { titlePrimary } from "$text";
import type { CreateStampHeaderProps, CreateStampType } from "$types/ui.d.ts";
import type { JSX } from "preact";

const CREATE_STAMP_TYPES: readonly CreateStampType[] = [
  "classic",
  "posh",
  "recursive",
  "music",
];

const CREATE_TYPE_LABELS: Record<CreateStampType, string> = {
  classic: "CLASSIC",
  posh: "POSH",
  recursive: "RECURSIVE",
  music: "MUSIC",
};

export function CreateStampHeader(
  { active = "classic" }: CreateStampHeaderProps = {},
) {
  const { navigate } = useSSRSafeNavigation();
  const stampType = active;
  // Use the same creation modes as the current chain’s navigation.
  const chain = getClientChainId();
  const stampTypes = CREATE_STAMP_TYPES.filter((type) =>
    chain !== "ecx" || !isEcxGatedPath(`/create/${type}`)
  );
  const options = stampTypes.map((type) => ({
    value: type,
    label: (chain === "ecx" && ECX_CREATE_TYPE_LABELS[type]) ||
      CREATE_TYPE_LABELS[type],
  }));
  const howtoByType: Record<CreateStampType, JSX.Element> = {
    classic: <StampCreateClassicInfo />,
    posh: <StampCreatePoshInfo />,
    recursive: <StampCreateRecursiveInfo />,
    music: (
      <ModalInfo title="HOW-TO" subtitle="CREATE A SOUND STAMP">
        <p>
          Upload your own audio. Select a section and compare the original with
          each synth. The title, music data and player go on{" "}
          {chain === "ecx" ? "eCash (ECX)" : "Bitcoin"}{" "}
          as a Classic stamp. Check the result and the full cost before signing.
          A broadcast cannot be undone.
        </p>
      </ModalInfo>
    ),
  };

  const handleTypeChange = (value: string) => {
    if (value === active) return;
    if (!CREATE_STAMP_TYPES.includes(value as CreateStampType)) return;
    navigate(`/create/${value}`);
  };

  return (
    <div class="flex flex-col w-full gap-1.5">
      <h1 class={titlePrimary}>CREATE</h1>

      <ScrollFadeRow deps={[stampType]}>
        {/* Stamp Type Selector - Left */}
        <div class="shrink-0">
          <SelectorButtons
            options={options}
            value={stampType}
            onChange={handleTypeChange}
            size="xs"
            color="primary"
          />
        </div>

        {/* Info - Right (how-to modal for the active stamp type) */}
        <div class="flex shrink-0 ml-auto">
          <InfoButton modal={howtoByType[stampType]} />
        </div>
      </ScrollFadeRow>
    </div>
  );
}
