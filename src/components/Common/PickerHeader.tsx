import {
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { drawerListHeader } from "@/components/ui/popover-list-styles";

/** A nested drawer's title, with the row it edits under it. */
export function PickerHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <DrawerHeader showCloseButton className={drawerListHeader}>
      <DrawerTitle>{title}</DrawerTitle>
      <DrawerDescription className="text-left wrap-anywhere">
        {description}
      </DrawerDescription>
    </DrawerHeader>
  );
}
