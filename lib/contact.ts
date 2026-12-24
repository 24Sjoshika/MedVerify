import { z } from "zod";
import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
} from "libphonenumber-js/max";
const names = new Intl.DisplayNames(["en"], { type: "region" });
export const countries = getCountries()
  .map((id) => ({
    id,
    label: names.of(id) + " (+" + getCountryCallingCode(id) + ")",
  }))
  .sort((a, b) => a.label.localeCompare(b.label, "en"));
export const genders = ["Female", "Male", "Other"] as const;
export const phoneTypes = ["Personal", "Main", "Work", "Other"] as const;
export const contact = z
  .object({
    gender: z.enum(genders),
    phoneType: z.enum(phoneTypes),
    country: z.enum(getCountries()),
    phone: z
      .string()
      .trim()
      .regex(/^[0-9 ()-]{5,24}$/),
  })
  .transform((v, ctx) => {
    const number = parsePhoneNumberFromString(v.phone, {
      defaultCountry: v.country,
      extract: false,
    });
    if (!number?.isValid() || number.country !== v.country) {
      ctx.addIssue({
        code: "custom",
        message: "Invalid national phone number",
      });
      return z.NEVER;
    }
    return { ...v, phone: number.number };
  });
