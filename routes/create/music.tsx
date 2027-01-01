import { CreateStampHeader } from "$header";
import { CreateStampMusicContent } from "$islands/content/createContent/CreateStampMusicContent.tsx";
import { containerBackground } from "$layout";

export default function MusicStampPage() {
  return (
    <div class={containerBackground}>
      <CreateStampHeader active="music" />
      <CreateStampMusicContent />
    </div>
  );
}
