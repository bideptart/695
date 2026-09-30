//@ts-nocheck

import { useState } from "react";
import { MenuItem } from "./MenuItem";
import { useSelector } from "react-redux";

interface CheckedState {
  [key: string]: boolean;
}

const defaultOptions = [
  { label: "View", value: "view" },
  { label: "Create", value: "create" },
  { label: "Edit", value: "edit" },
  { label: "Delete", value: "delete" },
];

const PHONE_SYSTEM_PERMISSION = ["ADMIN", "MANAGER"];

const RolesComp = ({
  checkedItems,
  setCheckedItems,
  isRolesViewOnly = false,
}) => {
  const userRole = useSelector(({ user }) => user?.user?.auth?.role);
  const handleCheck = (
    itemPath: string,
    checked: boolean,
    children: string[] = []
  ) => {
    const newCheckedItems = { ...checkedItems };
    const updateChildren = (path: string, isChecked: boolean) => {
      newCheckedItems[path] = isChecked;

      Object.keys(newCheckedItems).forEach((key) => {
        if (key.startsWith(`${path}.`)) {
          newCheckedItems[key] = isChecked;
        }
      });

      // If "create", "edit", or "delete" is checked, ensure "view" is checked
      if (
        path.endsWith("create") ||
        path.endsWith("edit") ||
        path.endsWith("delete")
      ) {
        const viewPath = path.replace(/(create|edit|delete)$/, "view");
        newCheckedItems[viewPath] = true;
      }

      // If "view" is unchecked, uncheck "create", "edit", and "delete"
      if (path.endsWith("view") && !isChecked) {
        const basePath = path.replace(/\.view$/, "");
        ["create", "edit", "delete"].forEach((action) => {
          const actionPath = `${basePath}.${action}`;
          if (newCheckedItems[actionPath]) {
            newCheckedItems[actionPath] = false;
          }
        });
      }
    };

    const preventViewUncheck = (path: string) => {
      if (path.endsWith("view")) {
        const basePath = path.replace(/\.view$/, "");

        const isAnyChecked = ["create", "edit", "delete"].some(
          (action) => newCheckedItems[`${basePath}.${action}`]
        );

        if (isAnyChecked) {
          newCheckedItems[path] = true;
        }
      }
    };

    updateChildren(itemPath, checked);
    preventViewUncheck(itemPath);

    const updateParentCheck = (path: string) => {
      if (!path) return;
      const parentPath = path.split(".").slice(0, -1).join(".");
      if (!parentPath) return;

      const childrenKeys = Object.keys(newCheckedItems).filter(
        (key) =>
          key.startsWith(`${parentPath}.`) &&
          key.split(".").length === parentPath.split(".").length + 1
      );

      const allChildrenChecked = childrenKeys.every(
        (childKey) => newCheckedItems[childKey]
      );
      const anyChildChecked = childrenKeys.some(
        (childKey) => newCheckedItems[childKey]
      );

      newCheckedItems[parentPath] = allChildrenChecked ? true : anyChildChecked;
      updateParentCheck(parentPath);
    };

    updateParentCheck(itemPath);
    setCheckedItems(newCheckedItems);
  };

  //console.log("checkedItems", checkedItems);
  return (
    <div className="bg-gray-50 p-3">
      <div className="space-y-1">
        <MenuItem
          label="Phone System"
          disabled={isRolesViewOnly}
          checked={checkedItems["phone_system"] || false}
          onCheck={(checked) =>
            handleCheck("phone_system", checked, [
              "group",
              "extension",
              "departmment",
              "ivr",
              "multiivr",
              "voicemail",
              "voicemailgroup",
              "phone",
              "autodialer",
              "campaign",
              "announcement",
            ])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="Extension"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["phone_system.extension"] || false}
            onCheck={(checked) =>
              handleCheck("phone_system.extension", checked)
            }
          />
          <MenuItem
            label="Department"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["phone_system.department"] || false}
            onCheck={(checked) =>
              handleCheck("phone_system.department", checked)
            }
          />
          <MenuItem
            label="IVR"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["phone_system.ivr"] || false}
            onCheck={(checked) => handleCheck("phone_system.ivr", checked)}
          />
          <MenuItem
            label="Multi IVR"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["phone_system.multiivr"] || false}
            onCheck={(checked) => handleCheck("phone_system.multiivr", checked)}
          />
          <MenuItem
            label="Voicemail"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["phone_system.voicemail"] || false}
            onCheck={(checked) =>
              handleCheck("phone_system.voicemail", checked)
            }
          />
          <MenuItem
            label="Voicemail Group"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["phone_system.voicemailgroup"] || false}
            onCheck={(checked) =>
              handleCheck("phone_system.voicemailgroup", checked)
            }
          />
          <MenuItem
            label="Phone"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["phone_system.phone"] || false}
            onCheck={(checked) => handleCheck("phone_system.phone", checked)}
          />
          <MenuItem
            label="Autodialer"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["phone_system.autodialer"] || false}
            onCheck={(checked) =>
              handleCheck("phone_system.autodialer", checked)
            }
          />
          <MenuItem
            label="Campaign"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["phone_system.campaign"] || false}
            onCheck={(checked) => handleCheck("phone_system.campaign", checked)}
          />
          <MenuItem
            label="Announcement"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["phone_system.announcement"] || false}
            onCheck={(checked) =>
              handleCheck("phone_system.announcement", checked)
            }
          />
        </MenuItem>
        <MenuItem
          label="Message"
          checked={checkedItems["message"] || false}
          onCheck={(checked) =>
            handleCheck("message", checked, ["sms", "mms", "fax"])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="SMS"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["message.sms"] || false}
            onCheck={(checked) => handleCheck("message.sms", checked)}
          />
          <MenuItem
            label="MMS"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["message.mms"] || false}
            onCheck={(checked) => handleCheck("message.mms", checked)}
          />
          <MenuItem
            label="FAX"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["message.fax"] || false}
            onCheck={(checked) => handleCheck("message.fax", checked)}
          />
        </MenuItem>
        <MenuItem
          label="Chat"
          checked={checkedItems["chat"] || false}
          onCheck={(checked) =>
            handleCheck("chat", checked, ["direct", "team_message"])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="Direct Chat"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["chat.direct"] || false}
            onCheck={(checked) => handleCheck("chat.direct", checked)}
          />
          <MenuItem
            label="Team Chat"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["chat.team_message"] || false}
            onCheck={(checked) => handleCheck("chat.team_message", checked)}
          />
        </MenuItem>
        <MenuItem
          label="Omni Channel"
          checked={checkedItems["omni_channel"] || false}
          onCheck={(checked) =>
            handleCheck("omni_channel", checked, [
              "facebook",
              "instagram",
              "whatsapp",
            ])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="Facebook"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["omni_channel.facebook"] || false}
            onCheck={(checked) => handleCheck("omni_channel.facebook", checked)}
          />
          <MenuItem
            label="Instagram"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["omni_channel.instagram"] || false}
            onCheck={(checked) =>
              handleCheck("omni_channel.instagram", checked)
            }
          />
          <MenuItem
            label="Whatsapp"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["omni_channel.whatsapp"] || false}
            onCheck={(checked) => handleCheck("omni_channel.whatsapp", checked)}
          />
        </MenuItem>
        <MenuItem
          label="Video"
          checked={checkedItems["video"] || false}
          onCheck={(checked) =>
            handleCheck("video", checked, [
              "recording",
              "transcription",
              "screen_sharing",
              "raise_hand",
              "conferencing",
              "grid_view",
              "chat",
              "multi_invite",
              "team_invite",
            ])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="Recording"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["video.recording"] || false}
            onCheck={(checked) => handleCheck("video.recording", checked)}
          />
          <MenuItem
            label="Transcription"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["video.transcription"] || false}
            onCheck={(checked) => handleCheck("video.transcription", checked)}
          />
          <MenuItem
            label="Raise Hand"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["video.raise_hand"] || false}
            onCheck={(checked) => handleCheck("video.raise_hand", checked)}
          />
          <MenuItem
            label="Conferencing"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["video.conferencing"] || false}
            onCheck={(checked) => handleCheck("video.conferencing", checked)}
          />
          <MenuItem
            label="Grid View"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["video.grid_view"] || false}
            onCheck={(checked) => handleCheck("video.grid_view", checked)}
          />
          <MenuItem
            label="Chat"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["video.chat"] || false}
            onCheck={(checked) => handleCheck("video.chat", checked)}
          />
          <MenuItem
            label="Multi Invite"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["video.multi_invite"] || false}
            onCheck={(checked) => handleCheck("video.multi_invite", checked)}
          />
          <MenuItem
            label="Team Invite"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["video.team_invite"] || false}
            onCheck={(checked) => handleCheck("video.team_invite", checked)}
          />
        </MenuItem>

        <MenuItem
          label="Integration"
          checked={checkedItems["integration"] || false}
          onCheck={(checked) =>
            handleCheck("integration", checked, ["zaiper", "zoho", "crm"])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="Zaiper"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["integration.zaiper"] || false}
            onCheck={(checked) => handleCheck("integration.zaiper", checked)}
          />
          <MenuItem
            label="Zoho"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["integration.zoho"] || false}
            onCheck={(checked) => handleCheck("integration.zoho", checked)}
          />
          <MenuItem
            label="Crm"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["integration.crm"] || false}
            onCheck={(checked) => handleCheck("integration.crm", checked)}
          />
        </MenuItem>
        <MenuItem
          label="Advanced Call Management"
          checked={checkedItems["advanced_call_management"] || false}
          onCheck={(checked) =>
            handleCheck("advanced_call_management", checked, [
              "recording",
              "transfer",
              "conference",
            ])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="Recording"
            level={1}
            checked={
              checkedItems["advanced_call_management.recording"] || false
            }
            onCheck={(checked) =>
              handleCheck("advanced_call_management.recording", checked)
            }
            disabled={isRolesViewOnly}
          />
          <MenuItem
            label="Transfer"
            level={1}
            checked={checkedItems["advanced_call_management.transfer"] || false}
            onCheck={(checked) =>
              handleCheck("advanced_call_management.transfer", checked)
            }
            disabled={isRolesViewOnly}
          />
          <MenuItem
            label="Conference"
            level={1}
            checked={
              checkedItems["advanced_call_management.conference"] || false
            }
            onCheck={(checked) =>
              handleCheck("advanced_call_management.conference", checked)
            }
            disabled={isRolesViewOnly}
          />
          <MenuItem
            label="Transcription"
            level={1}
            checked={
              checkedItems["advanced_call_management.transcription"] || false
            }
            onCheck={(checked) =>
              handleCheck("advanced_call_management.transcription", checked)
            }
            disabled={isRolesViewOnly}
          />
          <MenuItem
            label="Real Time"
            level={1}
            checked={checkedItems["advanced_call_management.realtime"] || false}
            onCheck={(checked) =>
              handleCheck("advanced_call_management.realtime", checked)
            }
            disabled={isRolesViewOnly}
          />
        </MenuItem>
        <MenuItem
          label="Calling Rates"
          checked={checkedItems["calling_rates"] || false}
          onCheck={(checked) =>
            handleCheck("calling_rates", checked, [
              "outbound_rates",
              "inbound_rates",
            ])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="Outbound Rates"
            level={1}
            checked={checkedItems["calling_rates.outbound_rates"] || false}
            onCheck={(checked) =>
              handleCheck("calling_rates.outbound_rates", checked)
            }
            disabled={isRolesViewOnly}
          />
          <MenuItem
            label="Inbound Rates"
            level={1}
            checked={checkedItems["calling_rates.inbound_rates"] || false}
            onCheck={(checked) =>
              handleCheck("calling_rates.inbound_rates", checked)
            }
            disabled={isRolesViewOnly}
          />
        </MenuItem>
        <MenuItem
          label="Billing"
          checked={checkedItems["billing"] || false}
          onCheck={(checked) =>
            handleCheck("billing", checked, ["plan", "purchase", "invoice"])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="Plan"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["billing.plan"] || false}
            onCheck={(checked) => handleCheck("billing.plan", checked)}
          />
          <MenuItem
            label="Purchase"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["billing.purchase"] || false}
            onCheck={(checked) =>
              handleCheck("calling_rates.purchase", checked)
            }
          />
          <MenuItem
            label="Invoice"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["billing.invoice"] || false}
            onCheck={(checked) => handleCheck("calling_rates.invoice", checked)}
          />
        </MenuItem>

        <MenuItem
          label="Reports"
          checked={checkedItems["reports"] || false}
          onCheck={(checked) =>
            handleCheck("reports", checked, ["call_log", "sms_log"])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="Call Log"
            level={1}
            checked={checkedItems["reports.call_log"] || false}
            onCheck={(checked) => handleCheck("reports.call_log", checked)}
            disabled={isRolesViewOnly}
          />
          <MenuItem
            label="SMS Log"
            level={1}
            checked={checkedItems["reports.sms_log"] || false}
            onCheck={(checked) => handleCheck("reports.sms_log", checked)}
            disabled={isRolesViewOnly}
          />
        </MenuItem>
        <MenuItem
          label="Settings"
          checked={checkedItems["settings"] || false}
          onCheck={(checked) =>
            handleCheck("settings", checked, [
              "settings.general",
              "settings.video",
              "settings.phone",
              "settings.notification",
              "settings.greeting",
              "settings.auto_recharge",
            ])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="General"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["settings.general"] || false}
            onCheck={(checked) => handleCheck("settings.general", checked)}
          />
          <MenuItem
            label="Video"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["settings.video"] || false}
            onCheck={(checked) => handleCheck("settings.video", checked)}
          />
          <MenuItem
            disabled={isRolesViewOnly}
            label="Phone"
            level={1}
            checked={checkedItems["settings.phone"] || false}
            onCheck={(checked) => handleCheck("settings.phone", checked)}
          />
          <MenuItem
            disabled={isRolesViewOnly}
            label="Notification"
            level={1}
            checked={checkedItems["settings.notification"] || false}
            onCheck={(checked) => handleCheck("settings.notification", checked)}
          />
          <MenuItem
            disabled={isRolesViewOnly}
            label="Greeting"
            level={1}
            checked={checkedItems["settings.greeting"] || false}
            onCheck={(checked) => handleCheck("settings.greeting", checked)}
          />
          <MenuItem
            label="Auto Recharge"
            level={1}
            disabled={isRolesViewOnly}
            checked={checkedItems["settings.auto_recharge"] || false}
            onCheck={(checked) =>
              handleCheck("settings.auto_recharge", checked)
            }
          />
        </MenuItem>
        <MenuItem
          label="Virtual Numbers"
          checked={checkedItems["virtual_numbers"] || false}
          onCheck={(checked) =>
            handleCheck("virtual_numbers", checked, [
              "virtual_numbers.buy_virtual_number",
              "virtual_numbers.local",
              "virtual_numbers.toll_free",
            ])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="Buy Virtual Number"
            level={1}
            checked={
              checkedItems["virtual_numbers.buy_virtual_number"] || false
            }
            onCheck={(checked) =>
              handleCheck("virtual_numbers.buy_virtual_number", checked)
            }
            disabled={isRolesViewOnly}
          />
          <MenuItem
            label="Local"
            level={1}
            checked={checkedItems["virtual_numbers.local"] || false}
            onCheck={(checked) => handleCheck("virtual_numbers.local", checked)}
            disabled={isRolesViewOnly}
          />
          <MenuItem
            label="Toll Free"
            level={1}
            checked={checkedItems["virtual_numbers.toll_free"] || false}
            onCheck={(checked) =>
              handleCheck("virtual_numbers.toll_free", checked)
            }
            disabled={isRolesViewOnly}
          />
        </MenuItem>

        <MenuItem
          label="Trial Plan Settings"
          checked={checkedItems["trail_plan_settings"] || false}
          onCheck={(checked) =>
            handleCheck("trail_plan_settings", checked, [
              "trail_plan_settings.add_user",
            ])
          }
          disabled={isRolesViewOnly}
        >
          <MenuItem
            label="Add User"
            level={1}
            checked={checkedItems["trail_plan_settings.add_user"] || false}
            onCheck={(checked) =>
              handleCheck("trail_plan_settings.add_user", checked)
            }
            disabled={isRolesViewOnly}
          />
        </MenuItem>
      </div>
    </div>
  );
};

export default RolesComp;

const RenderOneLevelComp = ({
  path,
  checkedItems,
  handleCheck,
  isRolesViewOnly,
}) => {
  return (
    <>
      {defaultOptions?.map((option) => (
        <MenuItem
          level={3}
          label={option?.label}
          checked={checkedItems[`${path}.${option?.value}`] || false}
          disabled={isRolesViewOnly}
          onCheck={(checked) =>
            handleCheck(`${path}.${option?.value}`, checked)
          }
        />
      ))}
    </>
  );
};

const RenderTwoLevelComp = ({
  label,
  path,
  checkedItems,
  handleCheck,
  disabled,
}) => {
  return (
    <MenuItem
      level={2}
      label={label}
      checked={checkedItems[path] || false}
      disabled={disabled}
      onCheck={(checked) =>
        handleCheck(path, checked, ["view", "create", "edit", "delete"])
      }
    >
      {defaultOptions?.map((option) => (
        <MenuItem
          level={3}
          label={option?.label}
          checked={checkedItems[`${path}.${option?.value}`] || false}
          disabled={disabled}
          onCheck={(checked) =>
            handleCheck(`${path}.${option?.value}`, checked)
          }
        />
      ))}
    </MenuItem>
  );
};
