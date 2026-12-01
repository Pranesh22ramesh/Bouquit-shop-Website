import React, { useState } from 'react';
import { FiEye, FiEyeOff } from 'react-icons/fi';
import { useLanguage } from '../context/LanguageContext';
export default function PasswordInput({ id, label = 'Password', ...props }) {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(false);
  const fieldLabel = t(label);
  return <div className="field"><label htmlFor={id}>{fieldLabel}</label><div className="password-field">
    <input {...props} id={id} type={visible ? 'text' : 'password'} maxLength={100} />
    <button className="icon-button" type="button" aria-label={t(visible ? 'Hide {label}' : 'Show {label}', { label: fieldLabel.toLowerCase() })}
      aria-pressed={visible} onClick={() => setVisible(!visible)}>{visible ? <FiEyeOff /> : <FiEye />}</button>
  </div></div>;
}
