/* One set of neutral, instructional placeholders for every field that asks a person for their own details.
   Never a realistic sample name, email, number or address: the real <label> stays the field's name. */
import { t } from './i18n';

export const PH = {
  name: () => t('Enter your name'),
  email: () => t('Enter your email (e.g. you@example.com)'),
  login: () => t('Enter your email or username'),
  phone: () => t('Enter your mobile number'),
  whatsapp: () => t('Enter WhatsApp number'),
  pin: () => t('Enter 6-digit PIN code'),
  address: () => t('Enter your address'),
  landmark: () => t('Enter a landmark (optional)'),
  city: () => t('Enter your city'),
  shop: () => t('Enter your shop name'),
};
